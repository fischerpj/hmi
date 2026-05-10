import { Hono } from 'hono/tiny'
import { cors } from 'hono/cors'

// V0 tiny / cors
// V1 /bgw/api/?param=gen.1.5 + c.json
// V2 timeout + cache
// V3 better-cache + favicon
// 1101 internal server error
// V3plus fix 1101

const app = new Hono()

app.use('*', async (c, next) => {
  c.header('x-worker-top', 'yes')
  await next()
})


// FIX favicon
app.get('/favicon.ico', c => {
  return c.body('', 204) // empty favicon, no error
})

// CACHING MIDDLEWARE FIRST
// Apply to ALL routes
// Global cache middleware
app.use('*', async (c, next) => {
  c.header('x-cache-mw','yes');
  
  const cache = caches.default
  const request = c.req.raw
  const url = new URL(request.url)

  // Extract version parameter
  const version = url.searchParams.get('param')

  // Build cache URL: pathname + version only
  const cacheUrl = new URL(url.origin + url.pathname)
  if (version) {
    cacheUrl.searchParams.set('param', version)
  }

  // Correct Request cloning (fixes 1101)
  const cacheKey = new Request(cacheUrl.toString(), {
    method: request.method,
    headers: request.headers
//    body: request.body,        // only allowed for POST/PUT
//    redirect: request.redirect
  })

  // Try Cloudflare cache
  const cached = await cache.match(cacheKey)
  if (cached) {
    cache.headers.set('x-cache-status', 'HIT');
    return cached
  }

  // Continue to route handler
  await next()

  // Ensure route returned a Response
  // Take Hono's response
  const res = c.res
  if (!res) {
    return new Response('Internal error: no response', { status: 500 })
  }

  // Force long-term caching
  const newHeaders = new Headers(res.headers)
  newHeaders.set('Cache-Control', 'public, max-age=31536000, immutable');
  newHeaders.set('x-cache-status', cached ? 'HIT' : 'MISS');
  newHeaders.set('x-version', version || 'none')
  newHeaders.set('x-cache-key', cacheURL.toString());

// Build the final response
  const newResponse = new Response(res.body, {
    status: res.status,
    headers: newHeaders
  })

  // Store in cache
  c.executionCtx.waitUntil(cache.put(cacheKey, newResponse.clone()))

  return newResponse
})



// 1. Enable CORS for all routes (*)
// This handles the OPTIONS preflight requests automatically.
app.use('*', cors())


// 3. Define the legacy BGW route
app.get('/bgw/api', async (c) => {
  return c.json({ok: true});
  // TimeStopping
  const startTime = performance.now();
  const req = c.req;

  // Parse Query Parameter
  const param = req.query('param') || "john3.17!SG21";
  const [searchQuery, versionQuery = "SG21"] = param.split("!", 2);
  
  const TIMEOUT_MS = 1000;
  const result = {
    error: null,
    error_details: null,
    duration_fetch: 0,
    timeout: TIMEOUT_MS,
    cacheStatus: "unknown",
    status: null,
    href: "",
    canon: `${searchQuery}!${versionQuery}@bgw`,
    ref: "",
    version: versionQuery,
    content: "tutu",
  };
  
  // Construct the BibleGateway URL
  // Example: https://www.biblegateway.com/passage/?search=John+3:16&version=NIV
//  const targetUrl = `https://www.biblegateway.com/passage/?search=${searchQuery}&version=${versionQuery}`
  const targetUrl = `https://www.biblegateway.com/passage/?search=gen1:1&version=KJVs`

  // Setup Fetch with Timeout
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);
  
  try {
    const response = await fetch(targetUrl, {
      method: req.method,
      headers: {
//         ...req.header(),
        'User-Agent': 'Cloudflare-Worker-Proxy',
      },
      // Only include body if not GET/HEAD
//      body: ["GET", "HEAD"].includes(req.method) ? undefined : await req.text(),
      signal: controller.signal
//      cf: {
//        cacheEverything: true,
//        cacheTtl: 3600,
//      },
    });
    
    clearTimeout(timeoutId);

    // Return the response body back to the browser client
    // Use c.html() if you want to pass the full HTML page, 
    // or c.text() for raw content.
    const body = await response.text()
//    const json = await response.json()

    // Craft-Add RESPONSE elements
    result.duration_fetch = performance.now() - startTime;
//    result.cacheStatus = response.headers.get("cf-cache-status");
    result.status = response.status;

//    return c.json(result)
    return c.html(body)
//    return c.json(json)
  } catch (err) {
    result.status = 500;
    result.error = "Fetch From BibleGateway Failed";
    result.error_details = err.message;
    return c.json(result, 200);
  }
})

// 404 fix
app.notFound(c => {
  return c.json({ error: 'Not found' }, 404)
})

export default app


/**
// Old way (Blocked by CORS)
// fetch('https://www.biblegateway.com/passage/...')

// New way (Allowed!)
const myWorkerUrl = 'https://hmi.pjafischer.workers.dev/bible/NIV/John3:16';
const response = await fetch(myWorkerUrl);
const html = await response.text();
console.log(html);
**/


