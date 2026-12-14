import type { Context } from 'hono'
import { describeRoute, resolver } from 'hono-openapi'
import { z } from 'zod'

import { factory } from '@/factory'
import { useCache } from '@/middleware/cache'
import { useAiErrorHandler } from '@/routes/api/llm/middleware/aiErrorHandler'
import { useLLMLogger } from '@/routes/api/llm/middleware/llmLogger'
import { sha256 } from '@/utils'

import {
  handleExtractTitle,
  handleExtractTitleLegacy,
  handleRunTask,
  validateRunTask,
  validateTitleInputOpenApi,
} from './llm.controller'
import { type RunTaskRequest, zRunTaskResponse } from './tasks'

// Runs after validation, so the key holds only the fields the task reads and
// extra body fields cannot force a paid cache miss.
async function runTaskCacheKey(c: Context) {
  const body = c.req.valid('json' as never) as RunTaskRequest
  const url = new URL(c.req.raw.url)
  url.pathname += sha256(JSON.stringify({ task: body.task, input: body.input }))
  return new Request(url.toString(), { method: 'GET' })
}

const useLLMCache = useCache({
  methods: ['POST'],
  maxAge: 60 * 60 * 24,
})

export const llmLegacy = factory.createApp()
export const llm = factory.createApp()
export const llmV2 = factory.createApp()

llmLegacy.use('*', useLLMLogger, useLLMCache, useAiErrorHandler())
llm.use('*', useLLMLogger, useLLMCache, useAiErrorHandler())
llmV2.use('*', useLLMLogger, useAiErrorHandler())

llmLegacy.post('/extractTitle', handleExtractTitleLegacy)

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
        description:
          'Rate limit reached. Retry-After gives the wait in seconds.',
      },
      503: {
        description:
          'AI service unavailable, or not offered in the caller region',
      },
    },
  }),
  validateTitleInputOpenApi,
  handleExtractTitle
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
            schema: resolver(zRunTaskResponse),
          },
        },
      },
      400: { description: 'Unknown task or invalid input' },
      429: {
        description:
          'Rate limit reached. Retry-After gives the wait in seconds.',
      },
      503: {
        description:
          'AI service unavailable, or not offered in the caller region',
      },
    },
  }),
  validateRunTask,
  useCache({
    methods: ['POST'],
    maxAge: 60 * 60 * 24,
    getCacheKey: runTaskCacheKey,
  }),
  handleRunTask
)
