import { Hono } from 'hono/tiny'
import { cors } from 'hono/cors'

// V0 tiny / cors
// V1 /bgw/api/?param=gen.1.5 + c.json
// V2b timeout + cf-cache + uagent mimic: OK
// V3 /bgw/cache works at 3ms

const app = new Hono()

// 1. Enable CORS for all routes (*)
// This handles the OPTIONS preflight requests automatically.
app.use('*', cors())

// BETTER BGW-CACHE RESPONSE
app.get('/bgw/cache', async (c) => {
  // TimeStopping
  const startTime = performance.now();
  const req = c.req;

  // if CACHE first HIT
  const cache = caches.default
  const cacheKey = new Request(req.url, { method: 'GET' })
  
  const cached = await cache.match(cacheKey);  // 1. Try cache enriched
  if (cached) {
    const json = await cached.json(); // Clone cached JSON and add duration

    const enriched = {
      ...json,
      duration_cache: Date.now() - startTime
    }

    return new Response(JSON.stringify(enriched), {
      headers: {
        'content-type': 'application/json',
        'x-cache-status': 'HIT'
      }})
  } // end of cached

  // 2. if MISS -> Fetch upstream
  // Parse Query Parameter from Incoming Request
  const param = req.query('param') || "john3.17!SG21"; // retrieve single value
  const [searchQuery, versionQuery = "SG21"] = param.split("!", 2);
 
  const upstreamUrl = `https://www.biblegateway.com/passage/?search=${searchQuery}&version=${versionQuery}`
  
  // TIMEOUT
  const TIMEOUT_MS = 1000; // milliseconds
  // Setup Fetch with Timeout
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);
  // Set a realistic User-Agent to avoid being blocked
  const userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36";
  
   // Prepare Result Structure and Properties Order
  const result = {
    error: null,
    error_details: null,
    duration_fetch: 0,
    duration_cache: null,
    timeout: TIMEOUT_MS,
    cacheStatus: "unknown",
    status: null,
    href: "",
    canon: `${searchQuery}!${versionQuery}@bgw`,
    ref: "",
    version: versionQuery,
    content: "",
  };
  
  //  FETCH attempt
  try {
    const upstreamResponse = await fetch(upstreamUrl, {
      method: req.method,
      headers: {
         ...req.header(),
        "User-Agent": userAgent
      },
      // Only include body if not GET/HEAD
//      body: ["GET", "HEAD"].includes(req.method) ? undefined : await req.text(),
      signal: controller.signal,
      cf: {
        cacheEverything: false,
        cacheTtl: 0, // 0 year
      },
    });
    
    clearTimeout(timeoutId);

    // Return the response body back to the browser client
    // Use c.html() if you want to pass the full HTML page, 
    // or c.text() for raw content.
    const body = await upstreamResponse.text()

    // Craft-Add RESULT elements
    result.duration_fetch = performance.now() - startTime;
//    result.cacheStatus = response.headers.get("cf-cache-status");
    result.status = response.status;

  // 4. Build final Worker response
    const response = new Response(JSON.stringify(result), {
      headers: {
        'content-type': 'application/json',
        'cache-control': 'public, max-age=31536000, immutable',
        'x-cache-status': 'MISS'
      }
    })
    
    // 4. Store processed result in Cloudflare cache
    c.executionCtx.waitUntil(cache.put(cacheKey, response.clone()))

    return response
    
//    return c.html(body)
//    return c.json(json)
    
  } catch (err) {
    result.status = 500;
    result.error = "Fetch From BibleGateway Failed";
    result.error_details = err.message;
    return c.json(result, 200);
  }
    
  
  // 3. Build tiny processed result
/**  const processed = {
    fetched: upstreamUrl,
    timestamp: Date.now()
  }
*/

/**
  const response = new Response(JSON.stringify(processed), {
    headers: {
      'content-type': 'application/json',
      'cache-control': 'public, max-age=31536000, immutable',
      'x-cache-status': 'MISS'
    }
  })
*/

})

// 3. Define the legacy BGW route; NO CACHE
app.get('/bgw/api', async (c) => {
  // TimeStopping
  const startTime = performance.now();
  const TIMEOUT_MS = 1000; // milliseconds
   // Set a realistic User-Agent to avoid being blocked
  const userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36";

  // Parse Query Parameter from Incoming Request
  const req = c.req;
  const param = req.query('param') || "john3.17!SG21"; // retrieve single value
  const [searchQuery, versionQuery = "SG21"] = param.split("!", 2);
  
  // Prepare Result Structure and Properties Order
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
  
  // Construct the BibleGateway URL as Target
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
        "User-Agent": userAgent
      },
      // Only include body if not GET/HEAD
      body: ["GET", "HEAD"].includes(req.method) ? undefined : await req.text(),
      signal: controller.signal,
      cf: {
        cacheEverything: true,
        cacheTtl: 31536000, // 1 year
      },
    });
    
    clearTimeout(timeoutId);

    // Return the response body back to the browser client
    // Use c.html() if you want to pass the full HTML page, 
    // or c.text() for raw content.
    const body = await response.text()
//    const json = await response.json()

    // Craft-Add RESULT elements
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

// 2. LEGACY TESTING: Define the proxy route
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
