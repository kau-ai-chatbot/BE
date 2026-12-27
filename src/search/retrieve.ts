import { embed } from '../ingest/embed.js';
import { getIndex, type SearchIndex } from './index.js';
import { stripFiller, type Hit } from './keyword.js';
import { asksOpenNow, isOpen } from './period.js';

const CANDIDATES = 100;
const RRF_K = 60;
/** 키워드 순위는 제목과 본문 두 번 더해지므로, 의미 순위도 같은 비중이 되게 한다. */
const SEMANTIC_WEIGHT = 2;
const QUERY_TIMEOUT_MS = 2_000;
/** 1년 이상 지난 글의 감점 비율. 같은 이름으로 반복되는 공지에서 최신 글을 앞세운다. */
const AGE_PENALTY = 0.15;

export interface RetrievedNotice {
  noticeId: number;
  score: number;
  /** 첫 조각, 그다음 관련도가 높은 순서의 조각. order는 원문에서의 순서다. */
  chunks: { text: string; order: number }[];
}

/** 제목, 본문 키워드, 의미 검색의 순위를 공지 단위로 합친다(RRF). 벡터가 없으면 키워드 순위만 쓴다. */
export function rank(
  index: SearchIndex,
  question: string,
  vector: Float32Array | null,
  { limit = 5, chunksPerNotice = 3, now = new Date() } = {},
): RetrievedNotice[] {
  const query = stripFiller(question);
  // 접수 중인 공지를 묻는 질문이면 후보를 자르기 전에 마감된 글을 뺀다.
  const open = asksOpenNow(question)
    ? new Set(index.notices.filter((n) => isOpen(n.applyEnd, now)).map((n) => n.id))
    : null;
  const pick = (search: (limit: number) => Hit[], noticeOf: (doc: number) => number) =>
    open
      ? search(Infinity).filter(({ doc }) => open.has(noticeOf(doc))).slice(0, CANDIDATES)
      : search(CANDIDATES);
  const ofTitle = (doc: number) => index.notices[doc]!.id;
  const ofChunk = (doc: number) => index.chunks[doc]!.noticeId;

  const chunkLists = [{ hits: pick((n) => index.texts.search(query, n), ofChunk), weight: 1 }];
  if (vector) {
    chunkLists.push({ hits: pick((n) => index.semantic(vector, n), ofChunk), weight: SEMANTIC_WEIGHT });
  }

  const noticeScores = new Map<number, number>();
  const chunkScores = new Map<number, number>();
  const add = (map: Map<number, number>, key: number, position: number, weight = 1) =>
    map.set(key, (map.get(key) ?? 0) + weight / (RRF_K + position + 1));

  pick((n) => index.titles.search(query, n), ofTitle).forEach(({ doc }, i) => add(noticeScores, ofTitle(doc), i));
  for (const { hits, weight } of chunkLists) {
    hits.forEach(({ doc }, i) => add(chunkScores, doc, i, weight));
    // 조각이 많은 공지가 유리하지 않도록 공지마다 가장 높은 조각의 순위만 센다.
    const order = new Set(hits.map(({ doc }) => index.chunks[doc]!.noticeId));
    [...order].forEach((id, i) => add(noticeScores, id, i, weight));
  }

  // 대상, 기간, 신청 방법은 공지 첫머리에 있는 경우가 많아 첫 조각은 항상 넣는다.
  const chunksOf = new Map<number, RetrievedNotice['chunks']>();
  for (const noticeId of noticeScores.keys()) {
    const order = index.firstChunk.get(noticeId);
    chunksOf.set(noticeId, order === undefined ? [] : [{ text: index.chunks[order]!.text, order }]);
  }
  for (const [doc] of [...chunkScores].sort((a, b) => b[1] - a[1])) {
    const { noticeId, text } = index.chunks[doc]!;
    const list = chunksOf.get(noticeId)!;
    if (list.length < chunksPerNotice && list[0]?.order !== doc) list.push({ text, order: doc });
  }

  const postedAt = (r: RetrievedNotice) => index.noticeById.get(r.noticeId)!.postedAt;
  const families = new Map<string, RetrievedNotice[]>();
  const sorted = [...noticeScores]
    .map(([noticeId, score]) => {
      const age = (now.getTime() - Date.parse(index.noticeById.get(noticeId)!.postedAt)) / 86_400_000;
      return {
        noticeId,
        score: score * (1 - AGE_PENALTY * Math.min(Math.max(age, 0) / 365, 1)),
        // 제목으로만 찾은 공지는 첫 조각을 쓴다.
        chunks: chunksOf.get(noticeId)!,
      };
    })
    .sort((a, b) => b.score - a.score);
  for (const result of sorted) {
    const family = titleFamily(index.noticeById.get(result.noticeId)!.title);
    families.set(family, [...(families.get(family) ?? []), result]);
  }
  // 매달 반복되는 공지는 점수 차이가 작아 최신 글이 밀리기 쉽다. 가장 관련 있는 글 다음에 최신 글을 넣는다.
  return [...families.values()]
    .flatMap(([best, ...rest]) => {
      const newest = rest.reduce<RetrievedNotice | null>((a, r) => (a && postedAt(a) >= postedAt(r) ? a : r), null);
      const second = newest && postedAt(newest) > postedAt(best!) ? { ...newest, score: best!.score } : rest[0];
      return second ? [best!, second] : [best!];
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** 괄호 안의 말과 숫자를 뺀 제목. 제목이 괄호뿐이면 원래 제목을 쓴다. */
export function titleFamily(title: string): string {
  const family = title.replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/[\d\s]+/g, '');
  return family || title;
}

export async function retrieve(question: string, limit = 5): Promise<RetrievedNotice[]> {
  let vector: Float32Array | null = null;
  try {
    vector = (await embed([question], 'RETRIEVAL_QUERY', QUERY_TIMEOUT_MS))[0]!;
  } catch (err) {
    console.error('[검색] 임베딩 실패, 키워드로만 검색:', err instanceof Error ? err.message.slice(0, 200) : err);
  }
  return rank(getIndex(), question, vector, { limit });
}
