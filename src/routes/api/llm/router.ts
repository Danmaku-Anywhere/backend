import { factory } from '@/factory'

import { llm, llmV2 } from './routes'

export const llmRouter = factory.createApp()

llmRouter.route('/v1', llm)
llmRouter.route('/v2', llmV2)
