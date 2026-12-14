import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createTestUrl } from '@/test-utils/createTestUrl'
import { makeUnitTestRequest } from '@/test-utils/makeUnitTestRequest'
import { aiRateLimit, aiResponse, aiRun } from '@/test-utils/mockBindings'

// The Miniflare cache persists across tests, so every test uses its own input.
const runId = Math.random().toString(36).slice(2, 8)
let caseId = 0

function newClient() {
  caseId += 1
  return {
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
        'CF-Connecting-IP': client.ip,
      },
      body: JSON.stringify(body),
    })
  )
}

const extracted = {
  isShow: true,
  title: 'Bluey S01',
  episode: 1,
  altTitles: [],
  episodeTitle: '',
}

describe('POST /llm/v2/run', () => {
  beforeEach(() => {
    aiRun.mockResolvedValue(aiResponse(JSON.stringify(extracted)))
  })

  afterEach(() => {
    aiRun.mockReset()
    aiRateLimit.mockClear()
  })

  it('runs the task with the server prompt and returns typed data', async () => {
    const client = newClient()

    const response = await runTask(client)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      success: true,
      task: 'extractTitle',
      data: extracted,
    })
    const [, inputs] = aiRun.mock.calls[0]
    expect(inputs.messages[1]).toEqual({ role: 'user', content: client.input })
  })

  it('answers 503 and caches nothing when the model output breaks the schema', async () => {
    const client = newClient()
    aiRun.mockResolvedValueOnce(aiResponse(JSON.stringify({ title: 1 })))

    const first = await runTask(client)
    const second = await runTask(client)

    expect(first.status).toBe(503)
    expect(second.status).toBe(200)
    expect(aiRun).toHaveBeenCalledTimes(2)
  })

  it('serves a repeat request from the cache', async () => {
    const client = newClient()

    await runTask(client)
    const second = await runTask(client)

    expect(second.status).toBe(200)
    expect(aiRun).toHaveBeenCalledTimes(1)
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

  it('answers 429 with a one-minute wait when the IP rate limit trips', async () => {
    aiRateLimit.mockResolvedValueOnce({ success: false })
    const client = newClient()

    const response = await runTask(client)

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('60')
    expect(await response.json()).toMatchObject({ error: 'rate_limited' })
    expect(aiRateLimit).toHaveBeenCalledWith({ key: `ip:${client.ip}` })
    expect(aiRun).not.toHaveBeenCalled()
  })

  it('rate limits a whole IPv6 /64 under one key', async () => {
    const client = { ...newClient(), ip: '2001:db8:1:2:aaaa::2' }

    await runTask(client)

    expect(aiRateLimit).toHaveBeenCalledWith({ key: 'ip:2001:db8:1:2::/64' })
  })

  it('applies the same rate limit to /llm/v1/extractTitle', async () => {
    aiRateLimit.mockResolvedValueOnce({ success: false })
    const client = newClient()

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
