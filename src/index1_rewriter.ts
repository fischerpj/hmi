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
// Pass 1: Sanitizer (remove script + svg) using ArrayBuffer
// ------------------------------------------------------------
async function sanitizeHtml(buffer: ArrayBuffer): Promise<string> {
  const decoder = new TextDecoder('utf-8')
  const html = decoder.decode(buffer)

  const sanitizer = new HTMLRewriter()
    .on('script', new RemoveHandler())
    .on('svg', new RemoveHandler())

  return sanitizer.transform(new Response(html)).text()
}

// ------------------------------------------------------------
// Pass 2: Extractor (keep only div.passage-content)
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
// Combined two-pass pipeline (buffer → sanitize → extract)
// ------------------------------------------------------------
async function sanitizeThenExtract(buffer: ArrayBuffer): Promise<string> {
  const sanitizedHtml = await sanitizeHtml(buffer)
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
// - Typed jsonResponse
// - Caches entire JSON envelope
// - cacheid in cache key (pseudo-delete)
// - from_cache in JSON
// - cache-status header: HIT / MISS
// - upstream fetch + arrayBuffer + two-pass HTMLRewriter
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
    if (cachedJson && cachedJson.data) {
      cachedJson.data.from_cache = true
    }
    c.header('cache-status', 'HIT')
    return c.json(cachedJson, cached.status)
  }

  // ------------------------------------------------------------
  // Cache MISS → try/catch/finally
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
        const buffer = await upstreamResp.arrayBuffer()
        passageHtml = await sanitizeThenExtract(buffer)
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
  } catch (err: any) {
    const { body, status } = makeJsonResponse({
      status: 500,
      errorCode: 'CACHE_ROUTE_ERROR',
      errorMessage: err?.message || 'Unexpected error in /bgw/cache'
    })
    return c.json(body, status)
  } finally {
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