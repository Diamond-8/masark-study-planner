/** One function for all AI requests: JSON in, JSON out, typed errors. Uses our proxy, or Claude in the hosted version. */
import { HOSTED, useHost } from './platform';

export type AiErrorCode =
  | 'offline' | 'bad_access_code' | 'server_not_configured' | 'quota_minute' | 'quota_day'
  | 'bad_output' | 'not_allowed' | 'usage_limit' | 'blocked' | 'too_large' | 'bad_key' | 'server';

export class AiError extends Error {
  constructor(public code: AiErrorCode, public retryMs = 0) { super(code); }
}

export type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
type JsonSchema = Record<string, unknown>;

/** Google has used more than one way to request JSON. Start with the current one and fall back on HTTP 400. */
const FORMATS: ((schema: JsonSchema) => object)[] = [
  (schema) => ({ responseFormat: { text: { mimeType: 'application/json', schema } } }),
  (schema) => ({ responseMimeType: 'application/json', responseJsonSchema: schema }),
  () => ({ responseMimeType: 'application/json' }),
];
let format = 0;

/** Free daily quotas reset at midnight Pacific time. */
export function msUntilQuotaReset(now = new Date()): number {
  const [h, m, s] = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).format(now).split(':').map(Number);
  return (86_400 - (h * 3600 + m * 60 + s)) * 1000 + 60_000;
}

export function parseJson(text: string): unknown {
  const body = text.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  try {
    return JSON.parse(body);
  } catch {
    throw new AiError('bad_output');
  }
}

async function call(path: string, accessCode: string, init: RequestInit = {}): Promise<Response> {
  if (!navigator.onLine) throw new AiError('offline');
  try {
    // Header values must be ASCII, so an Arabic code typed by mistake is encoded, not a crash.
    return await fetch(path, { ...init, headers: { 'content-type': 'application/json', 'x-access-code': encodeURIComponent(accessCode.trim()) } });
  } catch {
    throw new AiError('offline', 30_000); // connected, but the server did not answer: try again soon
  }
}

async function toError(res: Response): Promise<AiError> {
  const body = (await res.json().catch(() => null)) as any;
  const code = body?.error?.code;
  if (res.status === 401) return new AiError('bad_access_code');
  if (code === 'server_not_configured') return new AiError('server_not_configured');
  if (res.status === 413) return new AiError('too_large');
  if (res.status === 429) {
    const details: any[] = body?.error?.details ?? [];
    if (JSON.stringify(details).includes('PerDay')) return new AiError('quota_day', msUntilQuotaReset());
    const delay = parseFloat(details.find((d) => d.retryDelay)?.retryDelay ?? '30');
    return new AiError('quota_minute', Math.max(5, delay + 1) * 1000);
  }
  if (res.status === 403 || /API key/i.test(body?.error?.message ?? '')) return new AiError('bad_key');
  return new AiError('server', 20_000);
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

export async function generateJson(accessCode: string, system: string, parts: Part[], schema: JsonSchema, best = false): Promise<unknown> {
  if (HOSTED) return askClaude(system, parts, schema);
  for (;;) {
    const res = await call(best ? '/api/generate?best' : '/api/generate', accessCode, {
      method: 'POST',
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts }],
        generationConfig: { maxOutputTokens: 32_000, ...FORMATS[format](schema) },
      }),
    });
    if (res.status === 400) {
      const error = await toError(res);
      if (error.code === 'bad_key') throw error;
      if (format < FORMATS.length - 1) { format++; continue; }
      throw error;
    }
    if (!res.ok) throw await toError(res);
    const data = (await res.json().catch(() => null)) as any;
    const candidate = data?.candidates?.[0];
    if (data?.promptFeedback?.blockReason || ['SAFETY', 'RECITATION', 'PROHIBITED_CONTENT'].includes(candidate?.finishReason)) {
      throw new AiError('blocked');
    }
    const text = (candidate?.content?.parts ?? []).filter((p: any) => !p.thought).map((p: any) => p.text ?? '').join('');
    if (candidate?.finishReason === 'MAX_TOKENS' || !text) throw new AiError('bad_output');
    return parseJson(text);
  }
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
