import { env } from 'cloudflare:test'
import { afterEach, describe, expect, it } from 'vitest'

import { aiRun, aiResponse } from '@/test-utils/mockBindings'

import { AiUpstreamError, extractTitleWithAi } from './llm.service'
import { v2GenerationConfig, v2Prompt } from './prompt'

describe('extractTitleWithAi', () => {
  afterEach(() => {
    aiRun.mockReset()
  })

  function run() {
    return extractTitleWithAi({
      env,
      input: '<title>Bluey S01 E01</title>',
      systemInstruction: v2Prompt,
      generationConfig: v2GenerationConfig,
    })
  }

  it('runs the configured model through the AI Gateway with the prompt, input and schema', async () => {
    aiRun.mockResolvedValue(aiResponse('{"title":"Bluey"}'))

    await run()

    expect(aiRun).toHaveBeenCalledTimes(1)
    const [model, inputs, options] = aiRun.mock.calls[0]
    expect(model).toBe(env.AI_MODEL)
    expect(env.AI_MODEL).toBe('@cf/deepseek-ai/deepseek-v4.1-flash-1017')
    expect(inputs).toMatchObject({
      messages: [
        { role: 'system', content: v2Prompt },
        { role: 'user', content: '<title>Bluey S01 E01</title>' },
      ],
      temperature: 0.75,
      response_format: {
        type: 'json_schema',
        json_schema: v2GenerationConfig.schema,
      },
      chat_template_kwargs: { thinking: false, enable_thinking: false },
    })
    expect(options).toEqual({ gateway: { id: 'da-ai-gateway-name' } })
  })

  it('returns the parsed JSON content of the response', async () => {
    aiRun.mockResolvedValue(aiResponse('{"title":"Bluey"}'))

    await expect(run()).resolves.toEqual({ title: 'Bluey' })
  })

  it('throws AiUpstreamError when the response is not JSON', async () => {
    aiRun.mockResolvedValue(aiResponse('not json'))

    await expect(run()).rejects.toBeInstanceOf(AiUpstreamError)
  })

  it('throws AiUpstreamError when the AI binding fails', async () => {
    aiRun.mockRejectedValue(new Error('3040: Capacity temporarily exceeded'))

    await expect(run()).rejects.toBeInstanceOf(AiUpstreamError)
  })
})
