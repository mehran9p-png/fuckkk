import { fetchCryptoOhlcv, fetchLiveCrypto } from './providers/crypto';
import { fetchIranProxyQuotes, fetchLiveIran } from './providers/iran';
import { buildCorsHeaders, jsonResponse, type Env } from './utils/cors';

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: buildCorsHeaders(request, env) });
    }

    const url = new URL(request.url);
    const cacheTtl = Math.max(15, Number(env.CACHE_TTL_SECONDS || '30'));

    if (url.pathname === '/api/health') {
      return jsonResponse(
        {
          status: 'ok',
          timestamp: new Date().toISOString(),
          features: {
            kv_push_enabled: Boolean(env.PUSH_SUBSCRIPTIONS_KV),
            ai_advisor_proxy_enabled: Boolean(env.GEMINI_API_KEY),
          },
        },
        request,
        env
      );
    }


    if (url.pathname === '/api/iran/proxy-prices' && request.method === 'GET') {
      const iranProxy = await fetchIranProxyQuotes();
      return jsonResponse(iranProxy, request, env, 200, {
        'Cache-Control': `public, max-age=${cacheTtl}`,
      });
    }

    if (url.pathname === '/api/prices/live' && request.method === 'GET') {
      const cache = caches.default;
      const cacheKey = new Request(url.toString(), { method: 'GET' });
      const cached = await cache.match(cacheKey);
      if (cached) {
        const cloned = new Response(cached.body, cached);
        const cors = buildCorsHeaders(request, env);
        for (const [k, v] of Object.entries(cors)) cloned.headers.set(k, v);
        cloned.headers.set('X-Cache', 'HIT');
        return cloned;
      }

      const [cryptoRes, iranRes] = await Promise.all([fetchLiveCrypto(100), fetchLiveIran()]);
      const health = [...cryptoRes.health, ...iranRes.health];
      const assets = [...cryptoRes.assets, ...iranRes.assets];
      const payload = {
        schema_version: '1.1.0',
        generated_at: new Date().toISOString(),
        last_known_good: health.some((h) => h.fallback_used || h.status === 'red'),
        source_health: health,
        fx_rates: iranRes.fx_rates,
        assets,
      };
      const resp = jsonResponse(payload, request, env, 200, {
        'Cache-Control': `public, max-age=${cacheTtl}, stale-while-revalidate=${cacheTtl * 2}`,
        'X-Cache': 'MISS',
      });
      ctx.waitUntil(cache.put(cacheKey, resp.clone()));
      return resp;
    }

    if (url.pathname === '/api/prices/ohlcv' && request.method === 'GET') {
      const symbol = url.searchParams.get('symbol') || 'BTCUSDT';
      const interval = url.searchParams.get('interval') || '1d';
      const limit = Number(url.searchParams.get('limit') || '200');
      try {
        const candles = await fetchCryptoOhlcv(symbol, interval, limit);
        return jsonResponse({ symbol, interval, candles }, request, env, 200, {
          'Cache-Control': 'public, max-age=60',
        });
      } catch (err) {
        return jsonResponse({ error: String(err) }, request, env, 502);
      }
    }

    // Optional per-user FCM push token + alert rules (NO wealth data)
    if (url.pathname === '/api/push/register' && (request.method === 'POST' || request.method === 'DELETE')) {
      if (!env.PUSH_SUBSCRIPTIONS_KV) {
        return jsonResponse({ error: 'PUSH_SUBSCRIPTIONS_KV not bound' }, request, env, 501);
      }
      const body = (await request.json()) as { fcm_token?: string; alert_rules?: unknown[] };
      if (!body.fcm_token || body.fcm_token.length < 20) {
        return jsonResponse({ error: 'Invalid fcm_token' }, request, env, 400);
      }
      const hashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.fcm_token));
      const key = 'sub_' + Array.from(new Uint8Array(hashBuf)).slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
      if (request.method === 'DELETE') {
        await env.PUSH_SUBSCRIPTIONS_KV.delete(key);
        return jsonResponse({ deleted: true }, request, env);
      }
      await env.PUSH_SUBSCRIPTIONS_KV.put(
        key,
        JSON.stringify({ fcm_token: body.fcm_token, alert_rules: body.alert_rules || [], updated_at: new Date().toISOString() }),
        { expirationTtl: 60 * 60 * 24 * 60 } // 60 days auto-expiry
      );
      return jsonResponse({ registered: true }, request, env);
    }

    if (url.pathname === '/api/push/rules' && request.method === 'GET') {
      const secret = request.headers.get('X-Action-Secret');
      if (!env.ACTION_AUTH_TOKEN || secret !== env.ACTION_AUTH_TOKEN) {
        return jsonResponse({ error: 'Unauthorized' }, request, env, 401);
      }
      if (!env.PUSH_SUBSCRIPTIONS_KV) {
        return jsonResponse({ subscriptions: [] }, request, env);
      }
      const list = await env.PUSH_SUBSCRIPTIONS_KV.list({ prefix: 'sub_' });
      const subs = await Promise.all(
        list.keys.map(async (k) => {
          const raw = await env.PUSH_SUBSCRIPTIONS_KV!.get(k.name);
          return raw ? JSON.parse(raw) : null;
        })
      );
      return jsonResponse({ subscriptions: subs.filter(Boolean) }, request, env);
    }

    // Stateless Persian AI Advisor proxy (Phase 7 UI calls this)
    if (url.pathname === '/api/ai/advisor' && request.method === 'POST') {
      if (!env.GEMINI_API_KEY) {
        return jsonResponse({ error: 'GEMINI_API_KEY not configured on Worker' }, request, env, 501);
      }
      const body = (await request.json()) as { prompt?: string };
      if (!body.prompt || body.prompt.length > 16000) {
        return jsonResponse({ error: 'Invalid prompt length' }, request, env, 400);
      }
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${env.GEMINI_API_KEY}`;
      const gResp = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: body.prompt }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 1500 },
        }),
      });
      if (!gResp.ok) {
        return jsonResponse({ error: `Gemini upstream HTTP ${gResp.status}` }, request, env, 502);
      }
      const gData = (await gResp.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const answer = gData.candidates?.[0]?.content?.parts?.[0]?.text || '';
      return jsonResponse({ answer_fa: answer }, request, env);
    }

    return jsonResponse({ error: 'Not Found' }, request, env, 404);
  },
};
