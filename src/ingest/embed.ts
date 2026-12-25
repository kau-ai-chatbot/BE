import { setTimeout as sleep } from 'node:timers/promises';
import { env } from '../config/env.js';
import { gemini, isTransient, retryDelayMs } from '../config/gemini.js';
import { db } from '../db/db.js';

const MODEL = 'gemini-embedding-001';
export const DIMENSIONS = 768;
const BATCH = 30;
const MAX_WAITS = 5;

export async function embed(
  texts: string[],
  taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY',
  timeoutMs: number,
): Promise<Float32Array[]> {
  const res = await gemini().models.embedContent({
    model: MODEL,
    contents: texts,
    config: { taskType, outputDimensionality: DIMENSIONS, abortSignal: AbortSignal.timeout(timeoutMs) },
  });
  const vectors = (res.embeddings ?? []).map((e) => normalize(e.values ?? []));
  if (vectors.length !== texts.length || vectors.some((v) => v.length !== DIMENSIONS)) {
    throw new Error('임베딩 응답의 개수나 크기가 맞지 않습니다');
  }
  return vectors;
}

/** 768차원으로 줄인 벡터는 길이가 1이 아니어서, 내적이 코사인 유사도가 되도록 맞춘다. */
function normalize(values: number[]): Float32Array {
  const norm = Math.hypot(...values) || 1;
  return Float32Array.from(values, (v) => v / norm);
}

// 한도에 걸려 중간에 멈춰도 모든 공지의 앞부분은 먼저 검색되도록 한다.
const pendingStmt = db.prepare<[number], { id: number; text: string }>(`
  SELECT c.id, c.text FROM chunks c JOIN notices n ON n.id = c.notice_id
  WHERE c.embedding IS NULL ORDER BY c.ord, n.posted_at DESC, c.id LIMIT ?
`);
const countStmt = db.prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM chunks WHERE embedding IS NULL');
const saveStmt = db.prepare('UPDATE chunks SET embedding = ? WHERE id = ?');
const saveAll = db.transaction((rows: { id: number }[], vectors: Float32Array[]) => {
  rows.forEach((row, i) => saveStmt.run(Buffer.from(vectors[i]!.buffer), row.id));
});

/** 임베딩이 없는 조각을 처리한다. 한 번에 EMBED_MAX_PER_RUN개까지만 하고, 한도에 걸리면 멈춘 뒤 다음 실행 때 이어서 한다. */
export async function embedChunks(): Promise<void> {
  if (!env.GEMINI_API_KEY) return console.log('[임베딩] GEMINI_API_KEY가 없어 건너뜀');
  let done = 0;
  let waits = 0;
  for (let rows = pendingStmt.all(BATCH); rows.length > 0 && done < env.EMBED_MAX_PER_RUN; ) {
    try {
      saveAll(rows, await embed(rows.map((r) => r.text), 'RETRIEVAL_DOCUMENT', 60_000));
      done += rows.length;
      waits = 0;
      rows = pendingStmt.all(BATCH);
    } catch (err) {
      const delay = retryDelayMs(err);
      if (delay !== null && waits++ < MAX_WAITS) {
        await sleep(delay);
        continue;
      }
      if (!isTransient(err)) throw err;
      console.error('[임베딩] 중단:', err instanceof Error ? err.message.slice(0, 600) : err);
      break;
    }
  }
  console.log(`[임베딩] 완료 ${done}, 남음 ${countStmt.get()!.n}`);
}
