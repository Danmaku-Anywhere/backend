import type { TitleGenerationConfig } from './prompt'

export const TITLE_MODEL = '@cf/deepseek-ai/deepseek-v4.1-flash-1017'

export class AiUpstreamError extends Error {
  override name = 'AiUpstreamError'
}

type ChatCompletion = {
  choices?: { message?: { content?: string | null } }[]
}

// The generated AiModels map does not list this model yet.
type TitleModelBinding = {
  run(
    model: typeof TITLE_MODEL,
    inputs: Record<string, unknown>,
    options: AiOptions
  ): Promise<ChatCompletion>
}

type ExtractTitleParams = {
  env: Env
  input: string
  systemInstruction: string
  generationConfig: TitleGenerationConfig
}

export async function extractTitleWithAi({
  env,
  input,
  systemInstruction,
  generationConfig,
}: ExtractTitleParams) {
  const gatewayId = await env.DA_AI_GATEWAY_NAME.get()
  const { schema, temperature, topP, topK, maxTokens } = generationConfig

  let completion: ChatCompletion
  try {
    const ai = env.AI as unknown as TitleModelBinding
    completion = await ai.run(
      TITLE_MODEL,
      {
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: input },
        ],
        response_format: { type: 'json_schema', json_schema: schema },
        temperature,
        top_p: topP,
        top_k: topK,
        max_tokens: maxTokens,
        chat_template_kwargs: { thinking: false },
      },
      { gateway: { id: gatewayId } }
    )
  } catch (cause) {
    throw new AiUpstreamError('Workers AI request failed', { cause })
  }

  const content = completion.choices?.[0]?.message?.content ?? ''
  try {
    return JSON.parse(content)
  } catch (cause) {
    throw new AiUpstreamError('Model did not return JSON', { cause })
  }
}
