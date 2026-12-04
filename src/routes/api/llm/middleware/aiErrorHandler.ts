import { HTTPException } from 'hono/http-exception'

import { factory } from '@/factory'

import { AiUpstreamError } from '../llm.service'

export function useAiErrorHandler() {
  return factory.createMiddleware(async (c, next) => {
    await next()
    // Hono hands a handler's error to app.onError before it gets back here,
    // so a try/catch around next() never sees it. Remap the response instead.
    if (c.error instanceof AiUpstreamError) {
      console.error(c.error.message, c.error.cause)
      throw new HTTPException(503, {
        message:
          'AI service is temporarily unavailable, please try again later.',
      })
    }
  })
}
