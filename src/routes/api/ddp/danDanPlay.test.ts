import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { AuthUser } from '@/auth/types'
import '@/test-utils/mockBindings'
import { factory } from '@/factory'
import { createTestUrl } from '@/test-utils/createTestUrl'
import { makeUnitTestRequest } from '@/test-utils/makeUnitTestRequest'

import { ddpRouter } from './router'

describe('DanDanPlay API', () => {
  const fetchMock = vi.fn<(request: Request) => Promise<Response>>()

  const createAppWithUser = (user: AuthUser | null) => {
    const app = factory.createApp()
    app.use('*', async (c, next) => {
      c.set('authUser', user)
      return next()
    })
    app.route('/ddp', ddpRouter)
    return app
  }

  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    env.DDP_SERVICE = {
      fetch: fetchMock,
    } as any
  })

  it('returns 400 when path parameter is missing', async () => {
    const request = new Request(createTestUrl('/ddp/v1?keyword=test'))
    const response = await makeUnitTestRequest(request)

    expect(response.status).toBe(400)
    const data: any = await response.json()
    expect(data).toHaveProperty('error')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('forwards request to DDP service with preserved path query', async () => {
    const request = new Request(
      createTestUrl('/ddp/v1', {
        query: {
          path: '/v2/search/anime?keyword=nichijou',
        },
      })
    )
    const response = await makeUnitTestRequest(request)

    expect(response.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const forwardedRequest = fetchMock.mock.calls[0][0]
    expect(forwardedRequest.url).toBe(
      'http://example.com/v1?path=%2Fv2%2Fsearch%2Fanime%3Fkeyword%3Dnichijou'
    )
  })

  it('preserves additional query parameters when forwarding', async () => {
    const request = new Request(
      createTestUrl('/ddp/v1', {
        query: {
          path: '/v2/comment/12345?from=0&withRelated=true',
          source: 'legacy',
        },
      })
    )
    const response = await makeUnitTestRequest(request)

    expect(response.status).toBe(200)
    const forwardedRequest = fetchMock.mock.calls[0][0]
    expect(forwardedRequest.url).toBe(
      'http://example.com/v1?path=%2Fv2%2Fcomment%2F12345%3Ffrom%3D0%26withRelated%3Dtrue&source=legacy'
    )
  })

  it('sets da-authenticated header when user is signed in', async () => {
    const app = createAppWithUser({ id: 'user-1' } as AuthUser)
    const request = new Request(
      createTestUrl('/ddp/v1', { query: { path: '/v2/search/anime' } })
    )
    await makeUnitTestRequest(request, { app })

    const forwardedRequest = fetchMock.mock.calls[0][0]
    expect(forwardedRequest.headers.get('da-authenticated')).toBe('1')
  })

  it('does not set da-authenticated header when user is not signed in', async () => {
    const app = createAppWithUser(null)
    const request = new Request(
      createTestUrl('/ddp/v1', { query: { path: '/v2/search/anime' } })
    )
    await makeUnitTestRequest(request, { app })

    const forwardedRequest = fetchMock.mock.calls[0][0]
    expect(forwardedRequest.headers.get('da-authenticated')).toBeNull()
  })

  it('strips client-supplied da-authenticated header when not signed in', async () => {
    const app = createAppWithUser(null)
    const request = new Request(
      createTestUrl('/ddp/v1', { query: { path: '/v2/search/anime' } }),
      { headers: { 'da-authenticated': '1' } }
    )
    await makeUnitTestRequest(request, { app })

    const forwardedRequest = fetchMock.mock.calls[0][0]
    expect(forwardedRequest.headers.get('da-authenticated')).toBeNull()
  })

  it('transparent /api/* forwards the stripped path to the DDP service', async () => {
    const request = new Request(
      createTestUrl('/ddp/api/v2/search/anime', {
        query: { keyword: 'nichijou' },
      })
    )
    const response = await makeUnitTestRequest(request)

    expect(response.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const forwardedRequest = fetchMock.mock.calls[0][0]
    expect(forwardedRequest.url).toBe(
      'http://example.com/api/v2/search/anime?keyword=nichijou'
    )
  })

  it('transparent route strips client-supplied da-authenticated header when not signed in', async () => {
    const app = createAppWithUser(null)
    const request = new Request(
      createTestUrl('/ddp/api/v2/search/anime', {
        query: { keyword: 'nichijou' },
      }),
      { headers: { 'da-authenticated': '1' } }
    )
    await makeUnitTestRequest(request, { app })

    const forwardedRequest = fetchMock.mock.calls[0][0]
    expect(forwardedRequest.headers.get('da-authenticated')).toBeNull()
  })

  it('transparent route sets da-authenticated when the user is signed in', async () => {
    const app = createAppWithUser({ id: 'user-1' } as AuthUser)
    const request = new Request(
      createTestUrl('/ddp/api/v2/search/anime', {
        query: { keyword: 'nichijou' },
      })
    )
    await makeUnitTestRequest(request, { app })

    const forwardedRequest = fetchMock.mock.calls[0][0]
    expect(forwardedRequest.headers.get('da-authenticated')).toBe('1')
  })

  it('forwards a collect POST with its body and only its own da-authenticated header', async () => {
    const post = (user: AuthUser | null) =>
      makeUnitTestRequest(
        new Request(createTestUrl('/ddp/collect/comments'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'da-authenticated': 'forged',
          },
          body: '{"v":1}',
        }),
        { app: createAppWithUser(user) }
      )
    await post(null)
    await post({ id: 'user-1' } as AuthUser)

    const [anonymous, signedIn] = fetchMock.mock.calls.map(
      ([request]) => request
    )
    expect(anonymous.url).toBe('http://example.com/collect/comments')
    expect(anonymous.method).toBe('POST')
    expect(await anonymous.text()).toBe('{"v":1}')
    expect(anonymous.headers.get('da-authenticated')).toBeNull()
    expect(signedIn.headers.get('da-authenticated')).toBe('1')
  })

  it('forwards nothing but a POST to collect', async () => {
    const response = await makeUnitTestRequest(
      new Request(createTestUrl('/ddp/collect/comments')),
      { app: createAppWithUser(null) }
    )
    expect(response.status).toBe(404)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
