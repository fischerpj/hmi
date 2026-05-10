import { Hono } from 'hono/tiny'
import { cors } from 'hono/cors'
import { makeJsonResponse } from './jsonResponse'

// V4 duration, timeout

const app = new Hono()

// 1. Enable CORS for all routes (*)
// This handles the OPTIONS preflight requests automatically.
app.use('*', cors())

/**
 * 1. THE REMOVE HANDLER
 * Used to prune the DOM tree of unwanted elements (scripts, ads, etc.)
 */
class RemoveHandler {
  element(el) {
    el.remove();
  }
  text(text) {
    text.remove();
  }
}

/**
 * 2. THE SANITIZER (PASS 1)
 * A pre-configured HTMLRewriter that "cleans" the BibleGateway HTML
 */
const removeHandler = new RemoveHandler();

const Sanitizer = new HTMLRewriter()
  .on("script", removeHandler)
  .on("iframe", removeHandler)
  .on("svg", removeHandler)
  .on("h2", removeHandler)
  .on("h3", removeHandler)
  .on("a", removeHandler)
  .on("div.passage-other-trans", removeHandler)
  .on("div.footnotes", removeHandler)
  .on("sup.footnote", removeHandler);
      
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
    // TimeStopping
    const startTime = performance.now();
    let duration = 0;
    
    // Params
    const req = c.req;
    const param = c.req.query('param') || ''
    const cacheid = c.req.query('cacheid') || 'v3.1'
    
    const [searchQuery = 'gen.1.1', versionQuery = 'SG21'] =
      param.split('!', 2)
    
  // URL Build the BibleGateway
    const upstreamUrl = new URL("/passage/", "https://www.biblegateway.com");
      upstreamUrl.searchParams.set("search", searchQuery);
      upstreamUrl.searchParams.set("version", versionQuery);

  // Setup Cache
    const cache = caches.default
    const cacheKeyUrl = `${c.req.url}&cacheid=${encodeURIComponent(cacheid)}`
    const cacheKey = new Request(cacheKeyUrl, { method: 'GET' })
    
  // ------------------------------------------------------------
    // Cache HIT returns as_is
  // ------------------------------------------------------------
    const cached = await cache.match(cacheKey)
      if (cached) {
        const cachedJson = await cached.json()
        
        if (cachedJson?.data) {
          cachedJson.data.from_cache = true;
          cachedJson.duration= Date.now() - startTime;
        }
      
        c.header('cache-status', 'HIT')
        return c.json(cachedJson, cached.status)
      }
    
  // ------------------------------------------------------------
    // Cache MISS triggers FETCH & Processing
  // ------------------------------------------------------------
    try {
      let upstreamStatus: number | string | null = null
      let upstreamOk = false
      let passageHtml: string | null = null
        
        
    // TIMEOUT
      const TIMEOUT_MS = 1000; // milliseconds
    // Setup Fetch with Timeout
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);
    // Set a realistic User-Agent to avoid being blocked
      const userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36";
    
      ////
      const upstreamResp = await fetch(upstreamUrl, {
          method: c.req.method,
          headers: {
            ...c.req.header(),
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
      ////
      
        upstreamStatus = upstreamResp.status
        upstreamOk = upstreamResp.ok
          
//      if (upstreamResp.ok) {
        const sanitizedStream = await Sanitizer.transform(upstreamResp);
////            passageHtml = await sanitizeThenExtract(upstreamResp)

    /**
     * PASS 2: Extract specific data from the sanitized stream
     */
        let accumulatedContent = "";
        let accumulatedVersion = "";
        let accumulatedRef = "";
          
      const Extractor = new HTMLRewriter()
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
          
      // Execute the transformation by consuming the stream for its sid-effects
      await Extractor.transform(sanitizedStream).arrayBuffer();

      const content = accumulatedContent.trim();
      const ref = accumulatedRef.trim();
      const version = accumulatedVersion.trim();
      
      // Craft-Add RESPONSE elements
      duration = performance.now() - startTime;

      const { body, status } = makeJsonResponse({
        data: {
          param,
          searchQuery,
          versionQuery,
          cacheid,
          from_cache: false,
          upstream: {
            ok: upstreamOk,
            status: upstreamStatus
            },
//            passage_html: cleanResponse
        },
          duration,
          href: upstreamUrl,
          ref,
          version,
          content
          }
        )
        
        c.header('cache-status', 'MISS')
        const response = c.json(body, status)
        
        // fire cache
        c.executionCtx.waitUntil(cache.put(cacheKey, response.clone()))
        
        return response
      }
    
    catch (err: any) {
      const { body, status } = makeJsonResponse({
          upstreamStatus: 'FETCH_ERROR',
          upstreamOk: false,
          passageHtml: null,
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