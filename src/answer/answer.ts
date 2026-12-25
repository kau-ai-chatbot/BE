import { boards } from '../config/boards.js';
import { env } from '../config/env.js';
import { db } from '../db/db.js';
import { retrieve } from '../search/retrieve.js';
import { askGemini, askGroq, type LlmOutput } from './generate.js';
import { NOT_FOUND, pickChunks, userPrompt, type PromptNotice } from './prompt.js';

export interface Answer {
  answer: string;
  sources: string[];
}

export const UNAVAILABLE = '지금은 답변을 만들지 못했습니다. 잠시 후 다시 질문해 주세요.';

const TOTAL_TIMEOUT_MS = 8_000;
const MODEL_TIMEOUT_MS = 4_000;

interface Row {
  id: number;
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

const noticeStmt = db.prepare<[number], Row>(
  `SELECT n.id, n.board, n.title, n.posted_at AS postedAt, n.url,
     f.apply_start AS applyStart, f.apply_end AS applyEnd, f.method, f.target, f.summary
   FROM notices n LEFT JOIN facts f ON f.notice_id = n.id WHERE n.id = ?`,
);

export async function answerQuestion(question: string): Promise<Answer> {
  const deadline = Date.now() + TOTAL_TIMEOUT_MS;
  const rows = new Map<number, Row>();
  const notices: PromptNotice[] = [];
  for (const { noticeId, chunks } of pickChunks(await retrieve(question))) {
    const row = noticeStmt.get(noticeId);
    if (!row) continue;
    rows.set(row.id, row);
    notices.push({ ...row, board: boards.find((b) => b.id === row.board)?.name ?? row.board, chunks });
  }
  if (notices.length === 0) return { answer: NOT_FOUND, sources: [] };

  const output = await generate(userPrompt(question, notices), deadline);
  return output ? toAnswer(output, (id) => rows.get(id)?.url) : { answer: UNAVAILABLE, sources: [] };
}

// 한도는 모델마다 따로 계산되고, Gemini는 혼잡할 때 거절한다. 셋 중 하나만 되면 답할 수 있다.
const MODELS: [string, (prompt: string, timeoutMs: number) => Promise<LlmOutput>][] = [
  ['Groq', askGroq],
  ['Gemini', askGemini],
  ['Groq 예비', (prompt, timeoutMs) => askGroq(prompt, timeoutMs, env.LAST_RESORT_MODEL)],
];

async function generate(prompt: string, deadline: number): Promise<LlmOutput | null> {
  for (const [name, ask] of MODELS) {
    const left = deadline - Date.now();
    if (left <= 0) break;
    try {
      return await ask(prompt, Math.min(MODEL_TIMEOUT_MS, left));
    } catch (err) {
      console.error(`[답변] ${name} 실패:`, err instanceof Error ? err.message.slice(0, 300) : err);
    }
  }
  return null;
}

/** 출처는 모델이 고른 id로 DB에서 찾은 URL만 쓴다. 근거를 대지 못한 답은 내보내지 않는다. */
export function toAnswer(output: LlmOutput, urlOf: (id: number) => string | undefined): Answer {
  const sources = [...new Set(output.used_ids)].map(urlOf).filter((url) => url !== undefined);
  if (sources.length === 0 || output.answer.startsWith(NOT_FOUND.slice(0, -1))) {
    return { answer: NOT_FOUND, sources: [] };
  }
  return { answer: output.answer, sources };
}
