import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import '@/test-utils/mockBindings'
import { makeUnitTestRequest } from '@/test-utils/makeUnitTestRequest'

import { serveWebsitePrefix } from './websitePrefix'

describe('serveWebsitePrefix', () => {
  it.each([
    ['/core/ddp/v1?path=%2Fv2%2Fa', '/ddp/v1?path=%2Fv2%2Fa'],
    ['/core/ddp/api/v2/comment/1', '/ddp/api/v2/comment/1'],
    ['/core//evil.example/x', '//evil.example/x'],
    ['/core', '/core'],
    ['/corelib/x', '/corelib/x'],
    ['/ddp/api/v2/comment/1', '/ddp/api/v2/comment/1'],
  ])('serves %s as %s', async (path, expected) => {
    const response = await serveWebsitePrefix(
      new Request(`https://site.test${path}`),
      (request) => new Response(request.url)
    )
    expect(await response.text()).toBe(`https://site.test${expected}`)
  })

  it('keeps the method, headers and body', async () => {
    const response = await serveWebsitePrefix(
      new Request('https://site.test/core/backup', {
        method: 'POST',
        headers: { Origin: 'https://site.test', 'DA-Version': '1.0.0' },
        body: 'payload',
      }),
      async (request) =>
        Response.json({
          method: request.method,
          origin: request.headers.get('Origin'),
          version: request.headers.get('DA-Version'),
          body: await request.text(),
        })
    )
    expect(await response.json()).toEqual({
      method: 'POST',
      origin: 'https://site.test',
      version: '1.0.0',
      body: 'payload',
    })
  })

  it('keeps the status and headers of an answer without a body', async () => {
    const response = await serveWebsitePrefix(
      new Request('https://site.test/core/manifest'),
      () => new Response(null, { status: 304, headers: { ETag: '"a"' } })
    )
    expect(response.status).toBe(304)
    expect(response.headers.get('ETag')).toBe('"a"')
  })
})

describe('the worker behind the website prefix', () => {
  const fetchMock = vi.fn<(request: Request) => Promise<Response>>()

  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockImplementation(async () => Response.json({ ok: true }))
    env.DDP_SERVICE = { fetch: fetchMock } as any
  })

  it.each([
    ['/ddp/v1?path=%2Fv2%2Fcomment%2F1', '/v1?path=%2Fv2%2Fcomment%2F1'],
    ['/ddp/api/v2/comment/1', '/api/v2/comment/1'],
  ])('sends the service the same request for %s', async (path, forwarded) => {
    for (const prefix of ['', '/core']) {
      fetchMock.mockClear()
      const response = await makeUnitTestRequest(
        new Request(`https://site.test${prefix}${path}`, {
          headers: { Origin: 'https://site.test' },
        })
      )
      expect(response.status).toBe(200)
      const sent = fetchMock.mock.calls[0][0]
      expect(sent.url).toBe(`https://site.test${forwarded}`)
      expect(sent.headers.get('Origin')).toBe('https://site.test')
    }
  })

  it('serves HTML that cannot run scripts, only under the prefix', async () => {
    const mounted = await makeUnitTestRequest(
      new Request('https://site.test/core/scalar')
    )
    expect(mounted.headers.get('Content-Type')).toContain('text/html')
    expect(mounted.headers.get('Content-Security-Policy')).toBe('sandbox')
    expect(mounted.headers.get('X-Content-Type-Options')).toBe('nosniff')

    const direct = await makeUnitTestRequest(
      new Request('https://site.test/scalar')
    )
    expect(direct.status).toBe(200)
    expect(direct.headers.has('Content-Security-Policy')).toBe(false)
  })
})
