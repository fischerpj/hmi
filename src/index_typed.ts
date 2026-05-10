// src/index.ts
// routes are /, /boom, /bad

import { Hono } from 'hono/tiny'
import { cors } from 'hono/cors'
import type { Context } from 'hono/tiny'

// ------------------------------------------------------------
// Typed JSON envelope
// ------------------------------------------------------------
export type JsonResponse<T = unknown> = {
  success: boolean
  data: T | null
  error: { code: string; message: string } | null
}

const json = <T>(
  c: Context,
  opts: {
    status?: number
    data?: T
    errorCode?: string
    errorMessage?: string
  } = {}
) => {
  const status = opts.status ?? 200
  const ok = status >= 200 && status < 300

  const body: JsonResponse<T> = {
    success: ok,
    data: ok ? opts.data ?? null : null,
    error: ok
      ? null
      : {
          code: opts.errorCode ?? `HTTP_${status}`,
          message: opts.errorMessage ?? 'Unexpected error',
        },
  }

  return c.json(body, status)
}

// ------------------------------------------------------------
// RemoveHandler — reusable sanitizer
// ------------------------------------------------------------
class RemoveHandler {
  element(el: Element) {
    el.remove()
  }
}

const app = new Hono()

// ------------------------------------------------------------
// CORS
// ------------------------------------------------------------
app.use(
  '*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'OPTIONS'],
    allowHeaders: ['Content-Type'],
    maxAge: 86400,
  })
)

// ------------------------------------------------------------
// Error + 404
// ------------------------------------------------------------
app.onError((err, c) =>
  json(c, {
    status: 500,
    errorCode: 'INTERNAL_ERROR',
    errorMessage: err.message,
  })
)

app.notFound((c) =>
  json(c, {
    status: 404,
    errorCode: 'NOT_FOUND',
    errorMessage: 'Route not found',
  })
)

// ------------------------------------------------------------
// /bgw — Two‑pass HTMLRewriter with RemoveHandler
// ------------------------------------------------------------
app.get('/bgw/cache', async (c) => {
  // TimeStopping
  const startTime = performance.now();
  const req = c.req;

  if (!param) {
    return json(c, {
      status: 400,
      errorCode: 'MISSING_PARAM',
      errorMessage: 'Query parameter "param" is required',
    })
  }
  
  // 2. if MISS -> Fetch upstream
  // Parse Query Parameter from Incoming Request
  const param = req.query('param') || "john3.17!SG21"; // retrieve single value
  const [searchQuery, versionQuery = "SG21"] = param.split("!", 2);
 
  const upstreamUrl = `https://www.biblegateway.com/passage/?search=${searchQuery}&version=${versionQuery}`

  // Manual cache only
  const VERSION = 'v1'; // cache version
  const cache = caches.default
  const cacheKey = new Request(upstreamUrl, { method: 'GET' })

  // Try cache
  const cached = await cache.match(cacheKey)
  if (cached) {
    const html = await cached.text()
    return json(c, {
      data: { param, from_cache: true, html },
    })
  }
  
  ///
    // TIMEOUT
  const TIMEOUT_MS = 1000; // milliseconds
  // Setup Fetch with Timeout
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);
  // Set a realistic User-Agent to avoid being blocked
  const userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36";
  
   // Prepare Result Structure and Properties Order
  const result = {
//    error: null,
//    error_details: null,
    duration_fetch: 0,
    duration_cache: null,
    timeout: TIMEOUT_MS,
//    cacheStatus: "unknown",
//    status: null,
//    href: "",
    canon: `${searchQuery}!${versionQuery}@bgw`,
//    ref: "",
//    version: versionQuery,
    content: "",
  };
  
  ///
  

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

  if (!upstreamResponse.ok) {
    return json(c, {
      status: upstream.status,
      errorCode: 'UPSTREAM_ERROR',
      errorMessage: `BibleGateway returned HTTP ${upstream.status}`,
    })
  }

  // ------------------------------------------------------------
  // PASS 1 — SANITIZER (using the same removeHandler instance)
  // A pre-configured HTMLRewriter that "cleans" the BibleGateway HTML
  // ------------------------------------------------------------

  const removeHandler = new RemoveHandler();
  
  const sanitizer = new HTMLRewriter()
  .on("script", removeHandler)
  .on("iframe", removeHandler)
  .on("svg", removeHandler)
  .on("h2", removeHandler)
  .on("h3", removeHandler)
  .on("a", removeHandler)
  .on("div.passage-other-trans", removeHandler)
  .on("div.footnotes", removeHandler)
  .on("sup.footnote", removeHandler);

  /**
     * PASS 1: Apply the sanitizer to strip noise
  */
    const sanitizedStream = sanitizer.transform(upstreamResponse);

   /**
     * PASS 2: Extract specific data from the sanitized stream
     */
    let accumulatedContent = "";
    let accumulatedVersion = "";
    let accumulatedRef = "";
    let extracted = ''

    const extractor = new HTMLRewriter()
      .on("div.passage-content", {
        text(m) { accumulatedContent += m.text; }
      })
      .on("div.translation", {
        text(m) { accumulatedVersion += m.text; }
      })
      .on("div.bcv", {
        text(m) { accumulatedRef += m.text; }
      })
      .on("h3", {
        text(m) { 
          // Use h3 as fallback if bcv (Book/Chapter/Verse) is missing
          if (accumulatedRef === "") accumulatedRef = m.text; 
        }
      });

    // Execute the transformation by consuming the stream
    await extractor.transform(sanitizedStream).arrayBuffer();

    result.content = accumulatedContent.trim();
//    result.ref = accumulatedRef.trim();
//    result.version = accumulatedVersion.trim();
//    extracted = accumulatedContent.trim();
  
  ////////////

  // Store in cache
     // 4. Store processed result in Cloudflare cache
  c.executionCtx.waitUntil(cache.put(cacheKey, result.clone()))
  
/**  
  await cache.put(
    cacheKey,
    new Response(result, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=86400',
      },
    })
  )
*/

  return json(c, {
    data: { param, from_cached: false, html: result },
  })
  
 } catch (err) {
  return
  }
})

// ------------------------------------------------------------
// Cloudflare Worker export
// ------------------------------------------------------------
export default {
  fetch: app.fetch,
}
