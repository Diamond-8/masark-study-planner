export interface ModelEnv {
  GEMINI_API_KEY?: string;
  MODELS: string;
  /** Stronger model with a small free quota, tried first for lessons. */
  BEST_MODEL?: string;
  GEMINI_BASE: string;
}

/** Sends one request to the first model that can answer it. Returns null when none could be reached. */
export async function askModels(env: ModelEnv, body: ArrayBuffer | string, best: boolean): Promise<{ res: Response; model: string } | null> {
  let last: { res: Response; model: string } | null = null;
  for (const model of `${best ? (env.BEST_MODEL ?? '') : ''},${env.MODELS}`.split(',').map((m) => m.trim()).filter(Boolean)) {
    let res: Response;
    try {
      res = await fetch(`${env.GEMINI_BASE}/models/${model}:generateContent`, {
        method: 'POST', body, signal: AbortSignal.timeout(240_000),
        headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY!.trim() },
      });
    } catch {
      continue;
    }
    // Quota used up, model retired or overloaded: the next model may still work.
    if (res.status !== 429 && res.status !== 404 && res.status < 500) return { res, model };
    // Report the newest 429: it says when the last resort is available again.
    if (!last || last.res.status !== 429 || res.status === 429) last = { res: new Response(await res.arrayBuffer(), res), model };
  }
  return last;
}
