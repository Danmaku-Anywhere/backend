import { env } from 'cloudflare:test'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { getOrCreateAuth } from '@/auth/config'
import { ResendEmailService } from '@/email/resend'

/**
 * Resets a password through the real auth config and checks that every
 * session that existed before the reset stops working, while signing in with
 * the new password still does.
 */

function secret(value: string) {
  return { get: async () => value }
}

const sentEmails: string[] = []

beforeAll(() => {
  env.BETTER_AUTH_SECRET = secret('test-secret-test-secret-test-secret')
  env.GOOGLE_CLIENT_SECRET = secret('')
  env.RESEND_API_KEY = secret('re_test')
  vi.spyOn(ResendEmailService.prototype, 'send').mockImplementation(
    async (message) => {
      sentEmails.push(message.text ?? '')
    }
  )
})

function bearer(token: string) {
  return new Headers({ Authorization: `Bearer ${token}` })
}

describe('password reset', () => {
  it('signs out every existing session', async () => {
    const auth = await getOrCreateAuth(env)
    const email = 'reset@example.com'

    const signUp = await auth.api.signUpEmail({
      body: { email, password: 'old-password', name: 'Reset' },
    })
    const signIn = await auth.api.signInEmail({
      body: { email, password: 'old-password' },
    })
    expect(signUp.token).toBeTruthy()

    await auth.api.requestPasswordReset({ body: { email } })
    const resetToken = /token=([^\s&]+)/.exec(sentEmails.at(-1) ?? '')?.[1]
    expect(resetToken).toBeTruthy()

    await auth.api.resetPassword({
      body: { newPassword: 'new-password', token: resetToken ?? '' },
    })

    const before = [signUp.token ?? '', signIn.token]
    for (const token of before) {
      const session = await auth.api.getSession({ headers: bearer(token) })
      expect(session).toBeNull()
    }

    const fresh = await auth.api.signInEmail({
      body: { email, password: 'new-password' },
    })
    const session = await auth.api.getSession({ headers: bearer(fresh.token) })
    expect(session?.user.email).toBe(email)
  })
})
