import { env } from 'cloudflare:test'
import { type Mock, vi } from 'vitest'

const createSecretMock = (value: string) => {
  return {
    get: vi.fn(async () => value),
  }
}

export const aiRun: Mock = vi.fn()

export const aiRateLimit: Mock<RateLimit['limit']> = vi.fn(async () => ({
  success: true,
}))

export const aiResponse = (content: string) => ({
  choices: [{ index: 0, message: { role: 'assistant', content } }],
})

env.DA_AI_GATEWAY_NAME = createSecretMock('da-ai-gateway-name')
env.AI = { run: aiRun } as unknown as Ai
env.AI_RATE_LIMITER = { limit: aiRateLimit }
