import { factory } from '@/factory'

import { policyRouter } from './policy/controller'

export const configRouter = factory.createApp()

configRouter.route('/policy', policyRouter)
