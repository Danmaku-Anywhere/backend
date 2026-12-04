import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { makeUnitTestRequest } from '@/test-utils/makeUnitTestRequest'
import { aiResponse, aiRun } from '@/test-utils/mockBindings'

describe('AI errors through the app', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    aiRun.mockReset()
    vi.restoreAllMocks()
  })

  async function extractTitle(path: string, input: string) {
    const response = await makeUnitTestRequest(
      new Request(`http://example.com${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input }),
      })
    )
    return {
      status: response.status,
      body: await response.json<{ message: string; success: boolean }>(),
    }
  }

  const unavailable = {
    message: 'AI service is temporarily unavailable, please try again later.',
    success: false,
  }

  it.each(['/proxy/gemini/extractTitle', '/llm/v1/extractTitle'])(
    'answers 503 on %s when the AI binding fails',
    async (path) => {
      aiRun.mockRejectedValue(new Error('3040: Capacity temporarily exceeded'))

      const result = await extractTitle(
        path,
        `<title>binding fails ${path}</title>`
      )

      expect(result.status).toBe(503)
      expect(result.body).toEqual(unavailable)
    }
  )

  it('answers 503 when the model does not return JSON', async () => {
    aiRun.mockResolvedValue(aiResponse('not json'))

    const result = await extractTitle(
      '/llm/v1/extractTitle',
      '<title>model returns prose</title>'
    )

    expect(result.status).toBe(503)
    expect(result.body).toEqual(unavailable)
  })
})
