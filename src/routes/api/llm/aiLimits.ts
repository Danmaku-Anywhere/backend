import { and, eq, sql } from 'drizzle-orm'
import type { Context } from 'hono'

import type { Database } from '@/db'
import { aiUsage } from '@/db/schema/aiUsage'

type QuotaBucket = {
  key: string
  dailyLimit: number
}

export type AiLimitResult =
  | { allowed: true }
  | {
      allowed: false
      reason: 'rate_limited' | 'quota_exceeded'
      retryAfter: number
    }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// One host usually holds a whole IPv6 /64, so limits key on the prefix.
export function ipLimitKey(ip: string | undefined) {
  if (!ip) {
    return 'unknown'
  }
  if (!ip.includes(':')) {
    return ip
  }
  const mappedIpv4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)
  if (mappedIpv4) {
    return mappedIpv4[1]
  }
  const [head, tail = ''] = ip.split('::')
  const headParts = head ? head.split(':') : []
  const tailParts = tail ? tail.split(':') : []
  const missing = 8 - headParts.length - tailParts.length
  if (missing < 0) {
    return ip
  }
  const groups = [...headParts, ...Array(missing).fill('0'), ...tailParts]
  return `${groups
    .slice(0, 4)
    .map((g) => Number.parseInt(g || '0', 16).toString(16))
    .join(':')}::/64`
}

// The extension id is chosen by the client, so the IP and global buckets are
// what stop someone from rotating ids to get a fresh quota.
export function getQuotaBuckets(c: Context<{ Bindings: Env }>): QuotaBucket[] {
  const buckets: QuotaBucket[] = [
    { key: 'global', dailyLimit: 50_000 },
    { key: `ip:${ipLimitKey(c.get('ip'))}`, dailyLimit: 500 },
  ]
  const extensionId = c.get('extensionId')
  if (extensionId && UUID.test(extensionId)) {
    buckets.push({
      key: `client:${extensionId.toLowerCase()}`,
      dailyLimit: 100,
    })
  }
  return buckets
}

function utcDay(now: Date) {
  return now.toISOString().slice(0, 10)
}

function secondsUntilNextUtcDay(now: Date) {
  const next = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1
  )
  return Math.ceil((next - now.getTime()) / 1000)
}

async function charge(
  db: Database,
  bucket: QuotaBucket,
  day: string,
  cost: number
) {
  const rows = await db
    .insert(aiUsage)
    .values({ bucket: bucket.key, day, units: cost })
    .onConflictDoUpdate({
      target: [aiUsage.bucket, aiUsage.day],
      set: { units: sql`${aiUsage.units} + ${cost}` },
      setWhere: sql`${aiUsage.units} + ${cost} <= ${bucket.dailyLimit}`,
    })
    .returning({ units: aiUsage.units })
  return rows.length > 0
}

async function refund(
  db: Database,
  bucket: QuotaBucket,
  day: string,
  cost: number
) {
  await db
    .update(aiUsage)
    .set({ units: sql`${aiUsage.units} - ${cost}` })
    .where(and(eq(aiUsage.bucket, bucket.key), eq(aiUsage.day, day)))
}

export async function enforceAiLimits(
  c: Context<{ Bindings: Env }>,
  cost: number
): Promise<AiLimitResult> {
  const { success } = await c.env.AI_RATE_LIMITER.limit({
    key: `ip:${ipLimitKey(c.get('ip'))}`,
  })
  if (!success) {
    return { allowed: false, reason: 'rate_limited', retryAfter: 60 }
  }

  const now = new Date()
  const db = c.get('createDb')()
  const day = utcDay(now)
  const charged: QuotaBucket[] = []
  const refundCharged = () =>
    Promise.all(charged.map((b) => refund(db, b, day, cost)))
  for (const bucket of getQuotaBuckets(c)) {
    let accepted: boolean
    try {
      accepted = await charge(db, bucket, day, cost)
    } catch (error) {
      await refundCharged()
      throw error
    }
    if (!accepted) {
      await refundCharged()
      return {
        allowed: false,
        reason: 'quota_exceeded',
        retryAfter: secondsUntilNextUtcDay(now),
      }
    }
    charged.push(bucket)
  }
  return { allowed: true }
}
