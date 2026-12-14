import type { Context } from 'hono'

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

export async function isAiRateLimited(c: Context<{ Bindings: Env }>) {
  const { success } = await c.env.AI_RATE_LIMITER.limit({
    key: `ip:${ipLimitKey(c.get('ip'))}`,
  })
  return !success
}
