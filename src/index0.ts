import { Hono } from 'hono/tiny'
import { makeJsonResponse } from './jsonResponse'

const app = new Hono()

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
// Parses ?param=gen.1.1!KJV into searchQuery + versionQuery
// Defaults: searchQuery="gen.1.1", versionQuery="SG21"
// Caches the *entire* JSON response envelope
// ------------------------------------------------------------
app.get('/bgw/cache', async (c) => {
  const param = c.req.query('param') || ''

  // Destructure into exactly 2 elements with defaults
  const [searchQuery = 'gen.1.1', versionQuery = 'SG21'] =
    param.split('!', 2)

  const upstreamUrl = `https://www.biblegateway.com/passage/?search=${encodeURIComponent(
    searchQuery
  )}&version=${encodeURIComponent(versionQuery)}`

  // Cache key = full request URL
  const cache = caches.default
  const cacheKey = new Request(c.req.url, { method: 'GET' })

  // Try cache first
  const cached = await cache.match(cacheKey)
  if (cached) {
    return cached
  }

  // Build fresh JSON response
  const { body, status } = makeJsonResponse({
    data: {
      param,
      searchQuery,
      versionQuery,
      upstreamUrl
    }
  })

  const response = new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-status': 'MISS'
    }
  })

  // Async cache write
  c.executionCtx.waitUntil(cache.put(cacheKey, response.clone()))

  return response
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
