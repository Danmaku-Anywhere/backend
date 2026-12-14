import { z } from 'zod'

import {
  type TitleGenerationConfig,
  v2GenerationConfig,
  v2Prompt,
} from './prompt'

export type AiTask<Input extends z.ZodType, Output extends z.ZodType> = {
  input: Input
  output: Output
  prompt: string
  generationConfig: TitleGenerationConfig
  userMessage: (input: z.infer<Input>) => string
}

function defineTask<Input extends z.ZodType, Output extends z.ZodType>(
  task: AiTask<Input, Output>
) {
  return task
}

export const aiTasks = {
  extractTitle: defineTask({
    input: z
      .string()
      .min(10, 'input is too short')
      .max(4096, 'input is too long'),
    output: z.object({
      isShow: z.boolean(),
      title: z.string(),
      episode: z.number(),
      altTitles: z.array(z.string()),
      episodeTitle: z.string(),
    }),
    prompt: v2Prompt,
    generationConfig: v2GenerationConfig,
    userMessage: (input) => input,
  }),
}

export const zRunTaskRequest = z.discriminatedUnion('task', [
  z.object({
    task: z.literal('extractTitle'),
    input: aiTasks.extractTitle.input,
  }),
])

export const zRunTaskResponse = z.discriminatedUnion('task', [
  z.object({
    success: z.literal(true),
    task: z.literal('extractTitle'),
    data: aiTasks.extractTitle.output,
  }),
])

export type RunTaskRequest = z.infer<typeof zRunTaskRequest>
