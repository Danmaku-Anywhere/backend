// Production also answers under this path on the website's hostname (see the routes in
// wrangler.json), for networks where the API's own hostnames do not resolve.
const WEBSITE_PREFIX = '/api'

export async function serveWebsitePrefix(
  request: Request,
  serve: (request: Request) => Response | Promise<Response>
): Promise<Response> {
  const url = new URL(request.url)
  if (!url.pathname.startsWith(`${WEBSITE_PREFIX}/`)) {
    return serve(request)
  }
  url.pathname = url.pathname.slice(WEBSITE_PREFIX.length)
  const served = await serve(new Request(url, request))

  // The extension trusts scripts on the website's origin, so no page served from here may
  // run any. Some routes return HTML or relay another site's body.
  const response = new Response(served.body, served)
  response.headers.set('Content-Security-Policy', 'sandbox')
  response.headers.set('X-Content-Type-Options', 'nosniff')
  return response
}
