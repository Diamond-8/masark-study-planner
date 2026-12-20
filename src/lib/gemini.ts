/** Talks to Gemini: request format, error codes and answers. Used by the app and by the server. */

export type AiErrorCode =
  | 'offline' | 'bad_access_code' | 'server_not_configured' | 'quota_minute' | 'quota_day'
  | 'bad_output' | 'not_allowed' | 'usage_limit' | 'blocked' | 'too_large' | 'bad_key' | 'server';

export class AiError extends Error {
  constructor(public code: AiErrorCode, public retryMs = 0) { super(code); }
}

export type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
export type JsonSchema = Record<string, unknown>;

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

export async function toError(res: Response): Promise<AiError> {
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

/** `send` posts one request body and returns the raw answer of the Gemini API. */
export async function askGemini(send: (body: string) => Promise<Response>, system: string, parts: Part[], schema: JsonSchema): Promise<unknown> {
  for (;;) {
    const res = await send(JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts }],
      generationConfig: { maxOutputTokens: 32_000, ...FORMATS[format](schema) },
    }));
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
