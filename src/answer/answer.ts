import { setTimeout as sleep } from 'node:timers/promises';
import { boards } from '../config/boards.js';
import { env } from '../config/env.js';
import { db } from '../db/db.js';
import { retrieve } from '../search/retrieve.js';
import { completeAnswer } from './complete.js';
import { askGemini, askGroq, type LlmOutput, type LlmRequest } from './generate.js';
import { toWebAnswer, type WebAnswer } from './web.js';
import { NOT_FOUND, pickChunks, userPrompt, type PromptNotice } from './prompt.js';

export interface Answer {
  answer: string;
  sources: string[];
}

export const UNAVAILABLE = '지금은 답변을 만들지 못했습니다. 잠시 후 다시 질문해 주세요.';

const TOTAL_TIMEOUT_MS = 8_000;
const MODEL_TIMEOUT_MS = 4_000;

export interface Row {
  id: number;
  seq: string;
  board: string;
  title: string;
  postedAt: string;
  url: string;
  applyStart: string | null;
  applyEnd: string | null;
  method: string | null;
  target: string | null;
  summary: string | null;
}

// 시각 없이 시작일만 적힌 공지에 00:00이 저장된 경우가 있어, 시각을 떼고 날짜만 쓴다.
const noticeStmt = db.prepare<[number], Row>(
  `SELECT n.id, n.seq, n.board, n.title, n.posted_at AS postedAt, n.url,
     replace(f.apply_start, 'T00:00', '') AS applyStart, f.apply_end AS applyEnd, f.method, f.target, f.summary
   FROM notices n LEFT JOIN facts f ON f.notice_id = n.id WHERE n.id = ?`,
);

/** 관련 공지를 찾아 모델에 한 번 묻는다. 찾은 공지가 없으면 rows가 비고, 모든 모델이 실패하면 output이 null이다. */
async function ask(question: string, web: boolean): Promise<{ output: LlmOutput | null; rows: Map<number, Row> }> {
  const deadline = Date.now() + TOTAL_TIMEOUT_MS;
  const rows = new Map<number, Row>();
  const notices: PromptNotice[] = [];
  for (const { noticeId, chunks } of pickChunks(await retrieve(question))) {
    const row = noticeStmt.get(noticeId);
    if (!row) continue;
    rows.set(row.id, row);
    notices.push({ ...row, board: boards.find((b) => b.id === row.board)?.name ?? row.board, chunks });
  }
  const output = notices.length > 0 ? await generate({ prompt: userPrompt(question, notices), web }, deadline) : null;
  return { output, rows };
}

export async function answerQuestion(question: string): Promise<Answer> {
  const { output, rows } = await ask(question, false);
  if (rows.size === 0) return { answer: NOT_FOUND, sources: [] };
  if (!output) return { answer: UNAVAILABLE, sources: [] };
  const result = toAnswer(output, (id) => rows.get(id)?.url);
  if (result.sources.length === 0) return result;
  return { ...result, answer: completeAnswer(result.answer, question, usedRows(output, rows)) };
}

const usedRows = (output: LlmOutput | null, rows: Map<number, Row>): Row[] =>
  [...new Set(output?.used_ids ?? [])].flatMap((id) => rows.get(id) ?? []);

/** 웹 화면용 답변. 카드에 들어가는 값은 모델이 고른 공지를 DB에서 찾아 채운다. */
export async function answerForWeb(question: string): Promise<WebAnswer> {
  const { output, rows } = await ask(question, true);
  if (rows.size > 0 && !output) return { type: 'text', message: UNAVAILABLE, tickets: [], sources: [] };
  const answer = output ? toAnswer(output, (id) => rows.get(id)?.url) : { answer: NOT_FOUND, sources: [] };
  return toWebAnswer(answer, output?.as_tickets ?? false, usedRows(output, rows));
}

type Model = [name: string, call: (request: LlmRequest, timeoutMs: number) => Promise<LlmOutput>];

// 한도는 모델마다 따로 계산되고, Gemini는 혼잡할 때 거절한다. 셋 중 하나만 되면 답할 수 있다.
const MAIN: Model = ['Groq', askGroq];
const BACKUP: Model = ['Gemini', askGemini];
const LAST_RESORT: Model = ['Groq 예비', (request, timeoutMs) => askGroq(request, timeoutMs, env.LAST_RESORT_MODEL)];

/** 다시 부를 때 답을 만들 시간으로 최소한 남겨 둘 시간 */
const RETRY_RESERVE_MS = 1_500;

/** 한도 오류면 언제 다시 부를 수 있는지(ms) 알려 준다. */
export function retryDelay(err: unknown): number | null {
  const { status, headers } = (err ?? {}) as { status?: number; headers?: Headers };
  const seconds = status === 429 ? Number(headers?.get?.('retry-after') ?? NaN) : NaN;
  return Number.isFinite(seconds) ? seconds * 1000 : null;
}

export async function generate(
  request: LlmRequest, deadline: number, main = MAIN, backup = BACKUP, lastResort = LAST_RESORT,
): Promise<LlmOutput | null> {
  let retryAt: number | null = null;
  const attempt = async ([name, call]: Model): Promise<LlmOutput | null> => {
    const left = deadline - Date.now();
    if (left <= 0) return null;
    try {
      return await call(request, Math.min(MODEL_TIMEOUT_MS, left));
    } catch (err) {
      console.error(`[답변] ${name} 실패:`, err instanceof Error ? err.message.slice(0, 300) : err);
      const delay = retryDelay(err);
      if (name === main[0]) retryAt = delay === null ? null : Date.now() + delay;
      return null;
    }
  };

  const output = (await attempt(main)) ?? (await attempt(backup));
  if (output) return output;
  // 작은 예비 모델은 자주 틀리므로, 한도가 곧 풀리면 기다렸다가 주력 모델을 다시 부른다.
  if (retryAt !== null && Math.max(retryAt, Date.now()) + RETRY_RESERVE_MS <= deadline) {
    await sleep(Math.max(0, retryAt - Date.now()));
    const retried = await attempt(main);
    if (retried) return retried;
  }
  return attempt(lastResort);
}

/** 출처는 모델이 고른 id로 DB에서 찾은 URL만 쓴다. 근거를 대지 못한 답은 내보내지 않는다. */
export function toAnswer(output: LlmOutput, urlOf: (id: number) => string | undefined): Answer {
  const sources = [...new Set(output.used_ids)].map(urlOf).filter((url) => url !== undefined);
  if (sources.length === 0 || output.answer.startsWith(NOT_FOUND.slice(0, -1))) {
    return { answer: NOT_FOUND, sources: [] };
  }
  return { answer: plainText([output.answer, output.method, output.conditions].filter(Boolean).join(' ')), sources };
}

/** 모델이 전화번호나 날짜에 쓰는 특수 하이픈과 공백을 복사하고 검색할 수 있는 일반 문자로 바꾼다. */
const plainText = (text: string) => text.replace(/[\u2010-\u2013\u2212]/g, '-').replace(/[\u00a0\u2009\u202f]/g, ' ');
