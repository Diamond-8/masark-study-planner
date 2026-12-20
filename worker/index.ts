/**
 * Secure AI proxy. The browser never sees GEMINI_API_KEY; it sends ACCESS_CODE
 * and a ready-made Gemini request body, which is forwarded without being parsed
 * (keeps us far below the 10 ms CPU limit of the free plan).
 */
import { SyncStore } from './sync';
export { SyncStore };

interface Env {
  /** The student's own data, shared by their devices. */
  SYNC?: { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } };
  GEMINI_API_KEY?: string;
  ACCESS_CODE?: string;
  MODELS: string;
  /** Stronger model with a small free quota, tried first for lessons. */
  BEST_MODEL?: string;
  GEMINI_BASE: string;
}

const MAX_BODY_BYTES = 18 * 1024 * 1024;

const json = (status: number, code: string) =>
  new Response(JSON.stringify({ error: { code } }), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

/** Compares digests so the timing does not reveal how much of the code matched. */
async function sameSecret(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all(
    [a, b].map(async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))),
  );
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    if (!env.GEMINI_API_KEY || !env.ACCESS_CODE) return json(503, 'server_not_configured');
    if (!(await sameSecret(request.headers.get('x-access-code') ?? '', encodeURIComponent(env.ACCESS_CODE.trim())))) {
      return json(401, 'bad_access_code');
    }
    if (pathname === '/api/check') return Response.json({ ok: true });
    if (pathname === '/api/sync' || pathname.startsWith('/api/sync/')) {
      if (!env.SYNC) return json(503, 'server_not_configured');
      return env.SYNC.get(env.SYNC.idFromName('main')).fetch(request);
    }
    if (pathname !== '/api/generate' || request.method !== 'POST') return json(404, 'not_found');

    if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return json(413, 'too_large');
    const body = await request.arrayBuffer();
    if (body.byteLength > MAX_BODY_BYTES) return json(413, 'too_large');

    let last: Response | null = null;
    const models = `${searchParams.has('best') ? (env.BEST_MODEL ?? '') : ''},${env.MODELS}`;
    for (const model of models.split(',').map((m) => m.trim()).filter(Boolean)) {
      let res: Response;
      try {
        res = await fetch(`${env.GEMINI_BASE}/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY.trim() },
          body,
        });
      } catch {
        last = json(502, 'upstream_unreachable');
        continue;
      }
      // Quota used up, model retired or overloaded: the next model may still work.
      if (res.status === 429 || res.status === 404 || res.status >= 500) {
        // Report the newest 429: it says when the last resort is available again.
        if (!last || last.status !== 429 || res.status === 429) last = new Response(await res.arrayBuffer(), res);
        continue;
      }
      return new Response(res.body, {
        status: res.status,
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-model': model },
      });
    }
    return new Response(last?.body ?? null, {
      status: last?.status ?? 502,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  },
};
