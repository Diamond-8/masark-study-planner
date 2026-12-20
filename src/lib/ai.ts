/** One function for all AI requests of the app: JSON in, JSON out, typed errors. Uses our proxy, or Claude in the hosted version. */
import { AiError, askGemini, toError, type JsonSchema, type Part } from './gemini';
import { HOSTED, useHost } from './platform';

async function call(path: string, accessCode: string, init: RequestInit = {}): Promise<Response> {
  if (!navigator.onLine) throw new AiError('offline');
  try {
    // Header values must be ASCII, so an Arabic code typed by mistake is encoded, not a crash.
    return await fetch(path, { ...init, headers: { 'content-type': 'application/json', 'x-access-code': encodeURIComponent(accessCode.trim()) } });
  } catch {
    throw new AiError('offline', 30_000); // connected, but the server did not answer: try again soon
  }
}

/** Checks the access code. Resolves when the server is ready to use. */
export async function checkAccess(accessCode: string): Promise<void> {
  const res = await call('/api/check', accessCode);
  if (!res.ok) throw await toError(res);
}

const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function askClaude(system: string, parts: Part[], schema: JsonSchema): Promise<unknown> {
  const sample = await useHost('sample');
  if (!sample) throw new AiError('not_allowed');
  const images = parts.flatMap((p) => ('inlineData' in p ? [new Blob([fromBase64(p.inlineData.data)], { type: p.inlineData.mimeType })] : []));
  const text = parts.flatMap((p) => ('text' in p ? [p.text] : [])).join('\n');
  try {
    return await sample.json(
      `${system}\n\nReply with only one JSON value that matches this JSON Schema, with no other text:\n${JSON.stringify(schema)}\n\n=== MATERIAL ===\n${images.length ? `The images are, in order: ${text}` : text}`,
      { cache: false, ...(images.length ? { images } : {}) },
    );
  } catch (e) {
    const { code, reason } = e as { code?: string; reason?: string };
    if (code === 'rate_limited') throw new AiError(reason === 'usage_limit' ? 'usage_limit' : 'quota_minute');
    if (code === 'not_granted' || code === 'sampling_disabled' || code === 'not_declared' || code === 'session_expired') throw new AiError('not_allowed');
    if (code === 'refused') throw new AiError('blocked');
    if (code === 'prompt_too_large' || code === 'image_rejected') throw new AiError('too_large');
    if (code === 'invalid_json' || code === 'empty_completion') throw new AiError('bad_output');
    console.error('sample', code, (e as { message?: string }).message);
    throw new AiError(navigator.onLine ? 'server' : 'offline');
  }
}

export async function generateJson(accessCode: string, system: string, parts: Part[], schema: JsonSchema): Promise<unknown> {
  if (HOSTED) return askClaude(system, parts, schema);
  return askGemini((body) => call('/api/generate', accessCode, { method: 'POST', body }), system, parts, schema);
}

export async function toBase64(data: ArrayBuffer): Promise<string> {
  const url = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(new Blob([data]));
  });
  return url.slice(url.indexOf(',') + 1);
}
