import { Hono } from 'hono/tiny'
import { cors } from 'hono/cors'

// V0 tiny / cors
// V1 /bgw/api/?param=gen.1.5 + c.json
// V2 timeout + cache

const app = new Hono()

// 1. Enable CORS for all routes (*)
// This handles the OPTIONS preflight requests automatically.
app.use('*', cors())

// CACHING
// Apply to ALL routes
app.use('*', async (c, next) => {
  const cache = caches.default
  const request = c.req.raw

  // 1. Try Cloudflare cache first
  const cached = await cache.match(request)
  if (cached) {
    return cached
  }

  // 2. Continue to route handler
  await next()

  // 3. Take the response from Hono
  const res = c.res

  // 4. Rewrite headers for maximum caching
  const newHeaders = new Headers(res.headers)
  newHeaders.set('Cache-Control', 'public, max-age=31536000, immutable')

  const newResponse = new Response(res.body, {
    status: res.status,
    headers: newHeaders
  })

  // 5. Store in Cloudflare cache
  c.executionCtx.waitUntil(cache.put(request, newResponse.clone()))

  return newResponse
});

// 2. Define the proxy route
app.get('/bible/:version/:passage', async (c) => {
  const { version, passage } = c.req.param()
  
  // Construct the BibleGateway URL
  // Example: https://www.biblegateway.com/passage/?search=John+3:16&version=NIV
  const targetUrl = `https://www.biblegateway.com/passage/?search=${passage}&version=${version}`

  try {
    const response = await fetch(targetUrl, {
      headers: {
        'User-Agent': 'Cloudflare-Worker-Proxy',
      }
    })

    // Return the response body back to the browser client
    // Use c.html() if you want to pass the full HTML page, 
    // or c.text() for raw content.
    const body = await response.text()
    return c.html(body)
    
  } catch (err) {
    return c.json({ error: 'Failed to fetch from BibleGateway', details: err.message }, 500)
  }
})

// 3. Define the legacy BGW route
app.get('/bgw/api', async (c) => {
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
    content: "",
  };
  
  // Construct the BibleGateway URL
  // Example: https://www.biblegateway.com/passage/?search=John+3:16&version=NIV
  const targetUrl = `https://www.biblegateway.com/passage/?search=${searchQuery}&version=${versionQuery}`

  // Setup Fetch with Timeout
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);
  
  try {
    const response = await fetch(targetUrl, {
      method: req.method,
      headers: {
         ...req.header(),
        'User-Agent': 'Cloudflare-Worker-Proxy',
      },
      // Only include body if not GET/HEAD
      body: ["GET", "HEAD"].includes(req.method) ? undefined : await req.text(),
      signal: controller.signal,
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
    result.cacheStatus = response.headers.get("cf-cache-status");
    result.status = response.status;

    return c.json(result)
//    return c.html(body)
//    return c.json(json)
    
  } catch (err) {
    result.status = 500;
    result.error = "Fetch From BibleGateway Failed";
    result.error_details = err.message;
    return c.json(result, 200);
  }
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


