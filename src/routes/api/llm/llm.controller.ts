import type { Context } from 'hono'
import { validator } from 'hono-openapi'
import { z } from 'zod'

import { isAiRateLimited } from './aiLimits'
import { runAiTask } from './llm.service'
import { aiTasks, type RunTaskRequest, zRunTaskRequest } from './tasks'

const extractTitleSchema = z.object({ input: aiTasks.extractTitle.input })

export const validateTitleInputOpenApi = validator('json', extractTitleSchema)

export const validateRunTask = validator('json', zRunTaskRequest)

function rateLimitedResponse(c: Context) {
  return c.json(
    {
      success: false,
      error: 'rate_limited',
      message: 'Too many AI requests, please slow down.',
    },
    429,
    { 'Retry-After': '60' }
  )
}

export async function handleExtractTitle(c: Context<{ Bindings: Env }>) {
  const { input } = c.req.valid('json' as never) as z.infer<
    typeof extractTitleSchema
  >
  if (await isAiRateLimited(c)) {
    return rateLimitedResponse(c)
  }
  const result = await runAiTask(c.env, aiTasks.extractTitle, input)
  return c.json({ result, success: true }, 200)
}

export async function handleRunTask(c: Context<{ Bindings: Env }>) {
  const { task, input } = c.req.valid('json' as never) as RunTaskRequest
  if (await isAiRateLimited(c)) {
    return rateLimitedResponse(c)
  }
  const data = await runAiTask(c.env, aiTasks[task], input)
  return c.json({ success: true, task, data }, 200)
}
