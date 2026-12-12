import type { Context } from 'hono'
import { describeRoute, resolver } from 'hono-openapi'
import { z } from 'zod'

import { factory } from '@/factory'
import { useCache } from '@/middleware/cache'
import { requireClientId } from '@/middleware/requireClientId'
import { useAiErrorHandler } from '@/routes/api/llm/middleware/aiErrorHandler'
import { useLLMLogger } from '@/routes/api/llm/middleware/llmLogger'
import { sha256, tryCatch } from '@/utils'

import {
  handleExtractTitle,
  handleExtractTitleLegacy,
  handleRunTask,
  validateRunTask,
  validateTitleInputOpenApi,
} from './llm.controller'
import {
  v1GenerationConfig,
  v1Prompt,
  v2GenerationConfig,
  v2Prompt,
} from './prompt'

// Keyed on the fields the task reads, so extra body fields cannot force a
// paid cache miss.
async function runTaskCacheKey(c: Context) {
  const [body, err] = await tryCatch(() => c.req.json<unknown>())
  if (err) {
    return null
  }
  const parsed = zRunTaskCacheFields.safeParse(body)
  if (!parsed.success) {
    return null
  }
  const url = new URL(c.req.raw.url)
  url.pathname += sha256(JSON.stringify(parsed.data))
  return new Request(url.toString(), { method: 'GET' })
}

const zRunTaskCacheFields = z.object({ task: z.string(), input: z.string() })

const useLLMCache = useCache({
  methods: ['POST'],
  maxAge: 60 * 60 * 24,
})

export const llmLegacy = factory.createApp()
export const llm = factory.createApp()
export const llmV2 = factory.createApp()

llmLegacy.use('*', useLLMLogger, useLLMCache, useAiErrorHandler())
llm.use('*', useLLMLogger, useLLMCache, useAiErrorHandler())
llmV2.use(
  '*',
  useLLMLogger,
  useCache({
    methods: ['POST'],
    maxAge: 60 * 60 * 24,
    getCacheKey: runTaskCacheKey,
  }),
  useAiErrorHandler()
)

llmLegacy.post(
  '/extractTitle',
  validateTitleInputOpenApi,
  handleExtractTitleLegacy(v1Prompt, v1GenerationConfig)
)

llm.post(
  '/extractTitle',
  describeRoute({
    description: 'Extract title from input using LLM',
    responses: {
      200: {
        description: 'Successful extraction',
        content: {
          'application/json': {
            schema: resolver(
              z.object({
                success: z.boolean(),
                result: z.object({
                  isShow: z.boolean(),
                  title: z.string(),
                  episode: z.number(),
                  episodeTitle: z.string(),
                }),
              })
            ),
          },
        },
      },
      429: {
        description: 'Rate limit exceeded',
      },
      503: {
        description:
          'AI service unavailable, or not offered in the caller region',
      },
    },
  }),
  validateTitleInputOpenApi,
  handleExtractTitle(v2Prompt, v2GenerationConfig)
)

llmV2.post(
  '/run',
  describeRoute({
    description:
      'Run a server-defined AI task. The server owns the prompt, schema and model of each task.',
    responses: {
      200: {
        description: 'Task result',
        content: {
          'application/json': {
            schema: resolver(
              z.object({ success: z.literal(true), data: z.unknown() })
            ),
          },
        },
      },
      400: { description: 'Unknown task, invalid input or missing client id' },
      429: {
        description:
          'Rate limit or daily quota reached. Retry-After gives the wait in seconds.',
      },
      503: {
        description:
          'AI service unavailable, or not offered in the caller region',
      },
    },
  }),
  requireClientId,
  validateRunTask,
  handleRunTask
)
