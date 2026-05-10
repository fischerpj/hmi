import { Hono } from 'hono/tiny'
import { makeJsonResponse } from './jsonResponse'

const app = new Hono()

// ------------------------------------------------------------
// HTMLRewriter handlers
// ------------------------------------------------------------
class RemoveHandler {
  element(el: Element) {
    el.remove()
  }
}

class PassageExtractor {
  html = ''
  element(el: Element) {
    this.html = el.outerHTML
  }
}

// ------------------------------------------------------------
// Pass 1: Sanitizer (streaming, NO decoder, NO arrayBuffer)
// ------------------------------------------------------------
async function sanitizeHtmlResponse(resp: Response): Promise<string> {
  const sanitizer = new HTMLRewriter()
    .on('script', new RemoveHandler())
    .on('svg', new RemoveHandler())

  return sanitizer.transform(resp).text()
}

// ------------------------------------------------------------
// Pass 2: Extractor (forced transform using ArrayBuffer)
// ------------------------------------------------------------
async function extractPassage(buffer: ArrayBuffer): Promise<string> {
  const decoder = new TextDecoder('utf-8')
  const html = decoder.decode(buffer)

  const extractor = new PassageExtractor()

  await new HTMLRewriter()
    .on('div.passage-content', extractor)
    .transform(new Response(html))
    .text()

  return extractor.html
}

// ------------------------------------------------------------
// Combined two-pass pipeline
// ------------------------------------------------------------
async function sanitizeThenExtract(upstreamResp: Response): Promise<string> {
  // Pass 1: sanitize (stream)
  const sanitizedHtml = await sanitizeHtmlResponse(upstreamResp)

  // Pass 2: extract (buffer)
  const sanitizedBuffer = new TextEncoder().encode(sanitizedHtml).buffer
  return extractPassage(sanitizedBuffer)
}

// ------------------------------------------------------------
// Hello world
// ------------------------------------------------------------
app.get('/', (c) => {
  const { body, status } = makeJsonResponse({
    data: { message: 'Hello from Hono Tiny on Cloudflare Workers' }
  })
  return c.json(body, status)
})

// ------------------------------------------------------------
// Example failure route
// ------------------------------------------------------------
app.get('/fail', (c) => {
  const { body, status } = makeJsonResponse({
    status: 400,
    errorCode: 'BAD_REQUEST',
    errorMessage: 'Something went wrong'
  })
  return c.json(body, status)
})

// ------------------------------------------------------------
// Example thrown error
// ------------------------------------------------------------
app.get('/throw', () => {
  throw new Error('Boom')
})

// ------------------------------------------------------------
// /bgw/cache
// ------------------------------------------------------------
app.get('/bgw/cache', async (c) => {
  const param = c.req.query('param') || ''
  const cacheid = c.req.query('cacheid') || 'v1'

  const [searchQuery = 'gen.1.1', versionQuery = 'SG21'] =
    param.split('!', 2)

  const upstreamUrl = `https://www.biblegateway.com/passage/?search=${encodeURIComponent(
    searchQuery
  )}&version=${encodeURIComponent(versionQuery)}`

  const cache = caches.default
  const cacheKeyUrl = `${c.req.url}&cacheid=${encodeURIComponent(cacheid)}`
  const cacheKey = new Request(cacheKeyUrl, { method: 'GET' })

  // ------------------------------------------------------------
  // Cache HIT
  // ------------------------------------------------------------
  const cached = await cache.match(cacheKey)
  if (cached) {
    const cachedJson = await cached.json()
    if (cachedJson?.data) cachedJson.data.from_cache = true

    c.header('cache-status', 'HIT')
    return c.json(cachedJson, cached.status)
  }

  // ------------------------------------------------------------
  // Cache MISS
  // ------------------------------------------------------------
  try {
    let upstreamStatus: number | string | null = null
    let upstreamOk = false
    let passageHtml: string | null = null

    try {
      const upstreamResp = await fetch(upstreamUrl)
      upstreamStatus = upstreamResp.status
      upstreamOk = upstreamResp.ok

      if (upstreamResp.ok) {
        passageHtml = await sanitizeThenExtract(upstreamResp)
      }
    } catch {
      upstreamStatus = 'FETCH_ERROR'
      upstreamOk = false
      passageHtml = null
    }

    const { body, status } = makeJsonResponse({
      data: {
        param,
        searchQuery,
        versionQuery,
        upstreamUrl,
        cacheid,
        from_cache: false,
        upstream: {
          ok: upstreamOk,
          status: upstreamStatus
        },
        passage_html: passageHtml
      }
    })

    c.header('cache-status', 'MISS')
    const response = c.json(body, status)

    c.executionCtx.waitUntil(cache.put(cacheKey, response.clone()))

    return response
  }

  catch (err: any) {
    const { body, status } = makeJsonResponse({
      status: 500,
      errorCode: 'CACHE_ROUTE_ERROR',
      errorMessage: err?.message || 'Unexpected error in /bgw/cache'
    })
    return c.json(body, status)
  }

  finally {
    // Reserved for future logging / metrics
  }
})

// ------------------------------------------------------------
// Global error handler
// ------------------------------------------------------------
app.onError((err, c) => {
  const { body, status } = makeJsonResponse({
    status: 500,
    errorCode: 'INTERNAL_ERROR',
    errorMessage: err.message
  })
  return c.json(body, status)
})

// ------------------------------------------------------------
// 404 handler
// ------------------------------------------------------------
app.notFound((c) => {
  const { body, status } = makeJsonResponse({
    status: 404,
    errorCode: 'NOT_FOUND',
    errorMessage: 'Route not found'
  })
  return c.json(body, status)
})

export default app
