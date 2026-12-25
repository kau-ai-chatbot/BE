export interface Hit {
  doc: number;
  score: number;
}

/** 띄어쓰기와 조사에 흔들리지 않도록 한글은 두 글자씩, 영문·숫자는 단어로 나눈다. */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  for (const [word] of text.toLowerCase().matchAll(/[가-힣]+|[a-z]+|\d+/g)) {
    if (!/[가-힣]/.test(word) || word.length === 1) tokens.push(word);
    else for (let i = 0; i < word.length - 1; i++) tokens.push(word.slice(i, i + 2));
  }
  return tokens;
}

// 무엇을 찾는지와 무관한 물음말. 공지 본문에도 흔해서 엉뚱한 글의 점수를 올린다.
const FILLER =
  /언제(까지|부터)?(야|예요|인가요|이야|임|지)?|어떻게|어디(서|에서|로)?|얼마나|무엇|뭐(야|가|지)?|있(어|나요|을까|니|는지)\??|없(어|나요)\??|알려\s?(줘|주세요|줄래)|해야\s?(돼|해|하나요|되나요)|(하|되)나요|가능(해|한가요|할까)\??|궁금(해|합니다)|현재|지금|보통/g;

export function stripFiller(question: string): string {
  const stripped = question.replace(FILLER, ' ');
  return tokenize(stripped).length > 0 ? stripped : question;
}

const K1 = 1.2;
const B = 0.75;

/** 메모리 BM25 색인 */
export class KeywordIndex {
  private readonly postings = new Map<string, number[]>();
  private readonly lengths: number[] = [];
  private readonly averageLength: number;

  constructor(texts: string[]) {
    let total = 0;
    texts.forEach((text, doc) => {
      const tokens = tokenize(text);
      const counts = new Map<string, number>();
      for (const t of tokens) counts.set(t, (counts.get(t) ?? 0) + 1);
      for (const [t, n] of counts) {
        const list = this.postings.get(t);
        if (list) list.push(doc, n);
        else this.postings.set(t, [doc, n]);
      }
      this.lengths.push(tokens.length);
      total += tokens.length;
    });
    this.averageLength = total / (texts.length || 1);
  }

  search(query: string, limit: number): Hit[] {
    const size = this.lengths.length;
    const scores = new Float64Array(size);
    for (const token of new Set(tokenize(query))) {
      const list = this.postings.get(token);
      if (!list) continue;
      const df = list.length / 2;
      const idf = Math.log(1 + (size - df + 0.5) / (df + 0.5));
      for (let i = 0; i < list.length; i += 2) {
        const doc = list[i]!;
        const tf = list[i + 1]!;
        const norm = K1 * (1 - B + (B * this.lengths[doc]!) / this.averageLength);
        scores[doc]! += (idf * tf * (K1 + 1)) / (tf + norm);
      }
    }
    return topHits(scores, limit);
  }
}

export function topHits(scores: Float64Array, limit: number): Hit[] {
  const hits: Hit[] = [];
  scores.forEach((score, doc) => score > 0 && hits.push({ doc, score }));
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
