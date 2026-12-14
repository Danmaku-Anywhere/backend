import { z } from 'zod'

const zGeminiSuccessResponse = z.object({
  success: z.literal(true),
})

const zGeminiErrorResponse = z.object({
  success: z.literal(false),
  message: z.string(),
})

export const zExtractTitleSuccessResponse = zGeminiSuccessResponse.extend({
  success: z.literal(true),
  result: z.object({
    isShow: z.boolean(),
    title: z.string(),
    episode: z.number(),
    episodeTitle: z.string(),
  }),
})

export const zExtractTitleResponse = z.discriminatedUnion('success', [
  zExtractTitleSuccessResponse,
  zGeminiErrorResponse,
])

export type ExtractTitleResponse = z.infer<typeof zExtractTitleSuccessResponse>

export const aiTaskSchemas = {
  extractTitle: {
    input: z.string(),
    output: z.object({
      isShow: z.boolean(),
      title: z.string(),
      episode: z.number(),
      altTitles: z.array(z.string()),
      episodeTitle: z.string(),
    }),
  },
}

export type AiTaskName = keyof typeof aiTaskSchemas

export type AiTaskInput<Task extends AiTaskName> = z.input<
  (typeof aiTaskSchemas)[Task]['input']
>

export type AiTaskOutput<Task extends AiTaskName> = z.output<
  (typeof aiTaskSchemas)[Task]['output']
>
