// 검색 결과를 눈으로 확인하는 도구. 사용법: npm run search -- "질문" ["질문" ...]
import { db } from '../src/db/db.js';
import { getIndex } from '../src/search/index.js';
import { retrieve } from '../src/search/retrieve.js';

const noticeStmt = db.prepare<[number], { title: string; posted_at: string; url: string }>(
  'SELECT title, posted_at, url FROM notices WHERE id = ?',
);
getIndex();
for (const question of process.argv.slice(2)) {
  const start = performance.now();
  const results = await retrieve(question);
  console.log(`\n■ ${question} (${Math.round(performance.now() - start)}ms)`);
  for (const r of results) {
    const n = noticeStmt.get(r.noticeId)!;
    console.log(`  ${r.score.toFixed(4)} ${n.posted_at} ${n.title}\n         ${n.url}`);
  }
}
