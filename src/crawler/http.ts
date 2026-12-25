import { setTimeout as sleep } from 'node:timers/promises';
import { env } from '../config/env.js';

const USER_AGENT = 'KAU-Notice-Chatbot/0.1 (KAU AI Builders Challenge team project)';
const TIMEOUT_MS = 20_000;
const MAX_ATTEMPTS = 2;

let queue: Promise<unknown> = Promise.resolve();

/** 학교 서버 요청은 모두 이 함수를 거친다. 한 번에 하나씩, 요청 사이에 CRAWL_DELAY_MS를 쉰다. */
export function politeFetch<T>(url: string, read: (res: Response) => Promise<T>): Promise<T> {
  const task = queue.then(() => attempt(url, read));
  queue = task.catch(() => undefined).then(() => sleep(env.CRAWL_DELAY_MS));
  return task;
}

export function fetchHtml(url: string): Promise<string> {
  return politeFetch(url, (res) => res.text());
}

async function attempt<T>(url: string, read: (res: Response) => Promise<T>): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
      return await read(res);
    } catch (err) {
      if (n >= MAX_ATTEMPTS) throw err;
      await sleep(env.CRAWL_DELAY_MS * 2);
    }
  }
}
