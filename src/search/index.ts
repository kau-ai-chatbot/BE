import { db } from '../db/db.js';
import { DIMENSIONS } from '../ingest/embed.js';
import { KeywordIndex, topHits, type Hit } from './keyword.js';

export interface IndexedNotice {
  id: number;
  title: string;
  postedAt: string;
  applyEnd: string | null;
}

export interface IndexedChunk {
  noticeId: number;
  text: string;
}

export class SearchIndex {
  readonly titles: KeywordIndex;
  readonly texts: KeywordIndex;
  readonly noticeById: Map<number, IndexedNotice>;
  /** 공지마다 첫 조각의 위치 */
  readonly firstChunk = new Map<number, number>();

  constructor(
    readonly notices: IndexedNotice[],
    readonly chunks: IndexedChunk[],
    /** chunks와 같은 순서의 벡터. 임베딩이 없는 조각은 0으로 채워 점수가 0이 된다. */
    private readonly vectors: Float32Array,
  ) {
    this.titles = new KeywordIndex(notices.map((n) => n.title));
    this.texts = new KeywordIndex(chunks.map((c) => c.text));
    this.noticeById = new Map(notices.map((n) => [n.id, n]));
    chunks.forEach((c, i) => this.firstChunk.has(c.noticeId) || this.firstChunk.set(c.noticeId, i));
  }

  semantic(query: Float32Array, limit: number): Hit[] {
    const scores = new Float64Array(this.chunks.length);
    for (let doc = 0; doc < scores.length; doc++) {
      let dot = 0;
      const offset = doc * DIMENSIONS;
      for (let i = 0; i < DIMENSIONS; i++) dot += this.vectors[offset + i]! * query[i]!;
      scores[doc] = dot;
    }
    return topHits(scores, limit);
  }
}

const noticesStmt = db.prepare<[], IndexedNotice>(
  `SELECT n.id, n.title, n.posted_at AS postedAt, f.apply_end AS applyEnd
   FROM notices n LEFT JOIN facts f ON f.notice_id = n.id ORDER BY n.id`,
);
const chunksStmt = db.prepare<[], { notice_id: number; text: string; embedding: Buffer | null }>(
  'SELECT notice_id, text, embedding FROM chunks ORDER BY notice_id, ord',
);

let current: SearchIndex | undefined;

/** DB에서 색인을 새로 만든다. 다 만든 뒤 한 번에 바꾸므로 그동안 들어온 질문은 이전 색인으로 답한다. */
export function reloadIndex(): SearchIndex {
  const rows = chunksStmt.all();
  const vectors = new Float32Array(rows.length * DIMENSIONS);
  rows.forEach(({ embedding }, i) => {
    if (embedding) vectors.set(new Float32Array(new Uint8Array(embedding).buffer), i * DIMENSIONS);
  });
  current = new SearchIndex(
    noticesStmt.all(),
    rows.map((r) => ({ noticeId: r.notice_id, text: r.text })),
    vectors,
  );
  return current;
}

export function getIndex(): SearchIndex {
  return current ?? reloadIndex();
}
