import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createTestUrl } from '@/test-utils/createTestUrl'
import { makeUnitTestRequest } from '@/test-utils/makeUnitTestRequest'
import { aiRateLimit, aiResponse, aiRun } from '@/test-utils/mockBindings'

// The Miniflare cache and D1 persist across tests, so every test uses its own
// input, extension id and IP.
const runId = Math.random().toString(36).slice(2, 8)
let caseId = 0

function newClient() {
  caseId += 1
  return {
    extensionId: crypto.randomUUID(),
    ip: `10.${caseId}.0.1`,
    input: `<title>${runId}-${caseId} Bluey S01 E01</title>`,
  }
}

type Client = ReturnType<typeof newClient>

function runTask(
  client: Client,
  body: unknown = { task: 'extractTitle', input: client.input }
) {
  return makeUnitTestRequest(
    new Request(createTestUrl('/llm/v2/run'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'DA-Extension-Id': client.extensionId,
        'CF-Connecting-IP': client.ip,
      },
      body: JSON.stringify(body),
    })
  )
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

async function usedUnits(bucket: string) {
  const row = await env.DB.prepare(
    'SELECT units FROM ai_usage WHERE bucket = ? AND day = ?'
  )
    .bind(bucket, today())
    .first<{ units: number }>()
  return row?.units ?? 0
}

async function setUsedUnits(bucket: string, units: number) {
  await env.DB.prepare(
    'INSERT INTO ai_usage (bucket, day, units) VALUES (?, ?, ?)'
  )
    .bind(bucket, today(), units)
    .run()
}

describe('POST /llm/v2/run', () => {
  beforeEach(() => {
    aiRun.mockResolvedValue(
      aiResponse(
        JSON.stringify({
          isShow: true,
          title: 'Bluey S01',
          episode: 1,
          altTitles: [],
          episodeTitle: '',
        })
      )
    )
  })

  afterEach(() => {
    aiRun.mockReset()
    aiRateLimit.mockClear()
  })

  it('runs the task with the server prompt and returns its data', async () => {
    const client = newClient()

    const response = await runTask(client)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      success: true,
      data: {
        isShow: true,
        title: 'Bluey S01',
        episode: 1,
        altTitles: [],
        episodeTitle: '',
      },
    })
    const [, inputs] = aiRun.mock.calls[0]
    expect(inputs.messages[1]).toEqual({ role: 'user', content: client.input })
  })

  it('charges the client and IP buckets once per model call', async () => {
    const client = newClient()

    await runTask(client)

    expect(await usedUnits(`client:${client.extensionId}`)).toBe(1)
    expect(await usedUnits(`ip:${client.ip}`)).toBe(1)
  })

  it('does not charge a cache hit', async () => {
    const client = newClient()

    await runTask(client)
    const second = await runTask(client)

    expect(second.status).toBe(200)
    expect(aiRun).toHaveBeenCalledTimes(1)
    expect(await usedUnits(`client:${client.extensionId}`)).toBe(1)
  })

  it.each([
    {
      name: 'an unknown task',
      body: { task: 'chat', input: 'tell me a story please' },
    },
    {
      name: 'input that is too long',
      body: { task: 'extractTitle', input: 'x'.repeat(5000) },
    },
    {
      name: 'input that is too short',
      body: { task: 'extractTitle', input: 'short' },
    },
    { name: 'a missing task', body: { input: 'valid length input' } },
  ])('rejects $name without calling the model', async ({ body }) => {
    const response = await runTask(newClient(), body)

    expect(response.status).toBe(400)
    expect(aiRun).not.toHaveBeenCalled()
  })

  it('rejects a request without a client id', async () => {
    const client = newClient()
    const response = await makeUnitTestRequest(
      new Request(createTestUrl('/llm/v2/run'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task: 'extractTitle', input: client.input }),
      })
    )

    expect(response.status).toBe(400)
    expect(aiRun).not.toHaveBeenCalled()
  })

  it('answers 429 until the next UTC day once the client quota is used up', async () => {
    const client = newClient()
    await setUsedUnits(`client:${client.extensionId}`, 100)

    const response = await runTask(client)

    expect(response.status).toBe(429)
    expect(await response.json()).toMatchObject({
      success: false,
      error: 'quota_exceeded',
    })
    const retryAfter = Number(response.headers.get('Retry-After'))
    expect(retryAfter).toBeGreaterThan(0)
    expect(retryAfter).toBeLessThanOrEqual(24 * 60 * 60)
    expect(aiRun).not.toHaveBeenCalled()
  })

  it('applies the IP quota to a client that rotates its extension id', async () => {
    const client = newClient()
    await setUsedUnits(`ip:${client.ip}`, 500)

    const response = await runTask({
      ...client,
      extensionId: `${client.extensionId}-new`,
    })

    expect(response.status).toBe(429)
    expect(aiRun).not.toHaveBeenCalled()
  })

  it('answers 429 with a one-minute wait when the IP rate limit trips', async () => {
    aiRateLimit.mockResolvedValueOnce({ success: false })
    const client = newClient()

    const response = await runTask(client)

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('60')
    expect(await response.json()).toMatchObject({ error: 'rate_limited' })
    expect(aiRateLimit).toHaveBeenCalledWith({ key: `ip:${client.ip}` })
    expect(aiRun).not.toHaveBeenCalled()
    expect(await usedUnits(`client:${client.extensionId}`)).toBe(0)
  })

  it('refunds the buckets it already charged when a later one refuses', async () => {
    const client = newClient()
    await setUsedUnits(`client:${client.extensionId}`, 100)

    await runTask(client)

    expect(await usedUnits(`ip:${client.ip}`)).toBe(0)
  })

  it('counts a whole IPv6 /64 as one IP', async () => {
    const client = newClient()
    const prefix = `2001:db8:${caseId.toString(16)}:1`
    await setUsedUnits(`ip:${prefix}::/64`, 500)

    const response = await runTask({ ...client, ip: `${prefix}:aaaa::2` })

    expect(response.status).toBe(429)
  })

  it('charges only the IP bucket for an id that is not a UUID', async () => {
    const client = { ...newClient(), extensionId: 'not-a-uuid' }

    const response = await runTask(client)

    expect(response.status).toBe(200)
    expect(await usedUnits('client:not-a-uuid')).toBe(0)
    expect(await usedUnits(`ip:${client.ip}`)).toBe(1)
  })

  it('serves the cached result when the body carries extra fields', async () => {
    const client = newClient()

    await runTask(client)
    const second = await runTask(client, {
      task: 'extractTitle',
      input: client.input,
      junk: 1,
    })

    expect(second.status).toBe(200)
    expect(aiRun).toHaveBeenCalledTimes(1)
  })

  it('applies the same quota to /llm/v1/extractTitle', async () => {
    const client = newClient()
    await setUsedUnits(`ip:${client.ip}`, 500)

    const response = await makeUnitTestRequest(
      new Request(createTestUrl('/llm/v1/extractTitle'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': client.ip,
        },
        body: JSON.stringify({ input: client.input }),
      })
    )

    expect(response.status).toBe(429)
    expect(aiRun).not.toHaveBeenCalled()
  })

  it('rejects a request without a client id even when the result is cached', async () => {
    const client = newClient()
    await runTask(client)

    const response = await makeUnitTestRequest(
      new Request(createTestUrl('/llm/v2/run'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task: 'extractTitle', input: client.input }),
      })
    )

    expect(response.status).toBe(400)
  })

  it('caps legacy input at 4096 characters instead of rejecting it', async () => {
    const client = newClient()

    const response = await makeUnitTestRequest(
      new Request('http://example.com/proxy/gemini/extractTitle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': client.ip,
        },
        body: JSON.stringify({ input: client.input + 'x'.repeat(5000) }),
      })
    )

    expect(response.status).toBe(200)
    const [, inputs] = aiRun.mock.calls[0]
    expect(inputs.messages[1].content).toHaveLength(4096)
  })
})
