import { ApiError, GoogleGenAI } from '@google/genai';
import { env } from './env.js';

let client: GoogleGenAI | undefined;

export function gemini(): GoogleGenAI {
  return (client ??= new GoogleGenAI({ apiKey: env.GEMINI_API_KEY }));
}

/** 한도, 서버 혼잡, 키·결제 문제처럼 처리하던 자료와 무관해서 나중에 다시 하면 풀릴 수 있는 오류 */
export function isTransient(err: unknown): boolean {
  if (err instanceof ApiError) {
    return [401, 402, 403, 429].includes(err.status) || err.status >= 500 || /API key/i.test(err.message);
  }
  if (!(err instanceof Error)) return false;
  return err.name === 'TimeoutError' || err.name === 'AbortError' || /fetch failed/.test(err.message);
}

/** 분당 한도 초과면 기다릴 시간(ms)을, 하루 한도 초과 등 기다려도 소용없는 오류면 null을 돌려준다. */
export function retryDelayMs(err: unknown): number | null {
  if (!(err instanceof ApiError)) return null;
  if (err.status >= 500) return 10_000;
  if (err.status !== 429 || /PerDay/i.test(err.message)) return null;
  const seconds = Number(/"retryDelay":\s*"([\d.]+)s"/.exec(err.message)?.[1] ?? 30);
  return (seconds + 1) * 1000;
}
