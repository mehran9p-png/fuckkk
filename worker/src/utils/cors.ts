export interface Env {
  ALLOWED_ORIGINS: string;
  CACHE_TTL_SECONDS: string;
  GEMINI_API_KEY?: string;
  ACTION_AUTH_TOKEN?: string;
  PUSH_SUBSCRIPTIONS_KV?: KVNamespace;
}

export function buildCorsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const allowOrigin = allowed.includes(origin) ? origin : allowed[0] || '*';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Action-Secret',
    'Vary': 'Origin',
  };
}

export function jsonResponse(
  body: unknown,
  request: Request,
  env: Env,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...buildCorsHeaders(request, env),
      ...extraHeaders,
    },
  });
}
