import { z } from 'zod'

import {
  type TitleGenerationConfig,
  v2GenerationConfig,
  v2Prompt,
} from './prompt'

type AiTask = {
  input: z.ZodType<string>
  prompt: string
  generationConfig: TitleGenerationConfig
  cost: number
}

export const aiTasks = {
  extractTitle: {
    input: z
      .string()
      .min(10, 'input is too short')
      .max(4096, 'input is too long'),
    prompt: v2Prompt,
    generationConfig: v2GenerationConfig,
    cost: 1,
  },
} satisfies Record<string, AiTask>

export type AiTaskName = keyof typeof aiTasks

const taskNames = Object.keys(aiTasks) as [AiTaskName, ...AiTaskName[]]

export const zRunTaskRequest = z
  .object({ task: z.enum(taskNames), input: z.string() })
  .superRefine((body, ctx) => {
    const result = aiTasks[body.task].input.safeParse(body.input)
    if (result.success) {
      return
    }
    for (const issue of result.error.issues) {
      ctx.addIssue({ code: 'custom', message: issue.message, path: ['input'] })
    }
  })
