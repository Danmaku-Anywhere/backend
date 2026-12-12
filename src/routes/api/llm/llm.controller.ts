import type { Context } from 'hono'
import { validator } from 'hono-openapi'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'

import { enforceAiLimits } from './aiLimits'
import { runJsonPrompt } from './llm.service'
import type { TitleGenerationConfig } from './prompt'
import { aiTasks, zRunTaskRequest } from './tasks'

const extractTitleSchema = z.object({
  input: z
    .string()
    .min(10, 'input is too short')
    .max(4096, 'input is too long'),
})

export const validateTitleInputOpenApi = validator('json', extractTitleSchema)

type ExtractTitleValidated = z.infer<typeof extractTitleSchema>

async function limitResponse(c: Context<{ Bindings: Env }>, cost: number) {
  const limit = await enforceAiLimits(c, cost)
  if (limit.allowed) {
    return null
  }
  return c.json(
    {
      success: false,
      error: limit.reason,
      message: limitMessages[limit.reason],
    },
    429,
    { 'Retry-After': String(limit.retryAfter) }
  )
}

export function handleExtractTitle(
  prompt: string,
  config: TitleGenerationConfig
) {
  return async (c: Context<{ Bindings: Env }>) => {
    const { input } = c.req.valid('json' as never) as ExtractTitleValidated
    const limited = await limitResponse(c, aiTasks.extractTitle.cost)
    if (limited) {
      return limited
    }
    const result = await runJsonPrompt({
      env: c.env,
      input,
      systemInstruction: prompt,
      generationConfig: config,
    })
    return c.json({ result, success: true }, 200)
  }
}

export function handleExtractTitleLegacy(
  prompt: string,
  config: TitleGenerationConfig
) {
  return async (c: Context<{ Bindings: Env }>) => {
    const body = await c.req.json<{ input?: unknown }>()
    if (typeof body.input !== 'string') {
      throw new HTTPException(400, { message: 'input must be a string' })
    }
    const limited = await limitResponse(c, aiTasks.extractTitle.cost)
    if (limited) {
      return limited
    }
    const result = await runJsonPrompt({
      env: c.env,
      // Old extension versions send untrimmed page text, so cap it rather
      // than reject it.
      input: body.input.slice(0, 4096),
      systemInstruction: prompt,
      generationConfig: config,
    })
    return c.json({ result, success: true }, 200)
  }
}

export const validateRunTask = validator('json', zRunTaskRequest)

export async function handleRunTask(c: Context<{ Bindings: Env }>) {
  const { task, input } = c.req.valid('json' as never) as z.infer<
    typeof zRunTaskRequest
  >
  const { prompt, generationConfig, cost } = aiTasks[task]

  const limited = await limitResponse(c, cost)
  if (limited) {
    return limited
  }

  const data = await runJsonPrompt({
    env: c.env,
    input,
    systemInstruction: prompt,
    generationConfig,
  })
  return c.json({ success: true, data }, 200)
}

const limitMessages = {
  rate_limited: 'Too many AI requests, please slow down.',
  quota_exceeded: 'Daily AI quota reached, please try again tomorrow.',
}
