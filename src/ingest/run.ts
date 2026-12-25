import { pathToFileURL } from 'node:url';
import { boards, type Board } from '../config/boards.js';
import { env } from '../config/env.js';
import { fetchHtml } from '../crawler/http.js';
import { collectItems, parseList } from '../crawler/list.js';
import { parsePost } from '../crawler/post.js';
import { isKnown, saveNotice } from '../db/notices.js';
import { processAttachments } from './attachments.js';
import { buildChunks } from './chunk.js';
import { embedChunks } from './embed.js';
import { processFacts } from './facts.js';

const STOP_AFTER_KNOWN = 20;

async function crawlBoard(board: Board, full: boolean) {
  const oldest = new Date(Date.now() - env.CRAWL_MAX_AGE_DAYS * 86_400_000)
    .toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
  const items = await collectItems({
    fetchPage: async (page) => parseList(await fetchHtml(board.listUrl(page))),
    isKnown: (seq) => isKnown(board.id, seq),
    oldest,
    stopAfterKnown: full ? Infinity : STOP_AFTER_KNOWN,
  });
  console.log(`[${board.name}] 확인할 글 ${items.length}개`);

  const count = { new: 0, changed: 0, unchanged: 0, failed: 0 };
  // 오래된 글부터 저장한다. 중간에 끊겨도 빠진 글이 목록 위쪽에 남아 다음 증분 수집에서 채워진다.
  for (const item of items.reverse()) {
    const url = board.postUrl(item.seq);
    try {
      count[saveNotice(board.id, item.seq, url, parsePost(await fetchHtml(url), url))]++;
    } catch (err) {
      count.failed++;
      console.error(`[${board.name}] 건너뜀 seq=${item.seq}:`, err);
    }
  }
  console.log(
    `[${board.name}] 신규 ${count.new}, 변경 ${count.changed}, 동일 ${count.unchanged}, 실패 ${count.failed}`,
  );
  return count.failed;
}

/** 게시판 하나가 실패해도 나머지는 계속한다. 예외를 던지지 않고 실패 건수를 돌려준다. */
export async function runIngest({ full = false, attachmentsOnly = false } = {}): Promise<number> {
  let failed = 0;
  for (const board of attachmentsOnly ? [] : boards) {
    try {
      failed += await crawlBoard(board, full);
    } catch (err) {
      failed++;
      console.error(`[${board.name}] 수집 실패:`, err);
    }
  }
  try {
    await processAttachments();
  } catch (err) {
    failed++;
    console.error('[첨부] 처리 실패:', err);
  }
  try {
    await processFacts();
  } catch (err) {
    failed++;
    console.error('[정리] 처리 실패:', err);
  }
  try {
    buildChunks();
    await embedChunks();
  } catch (err) {
    failed++;
    console.error('[임베딩] 처리 실패:', err);
  }
  return failed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const failed = await runIngest({
    full: process.argv.includes('--full'),
    attachmentsOnly: process.argv.includes('--attachments'),
  });
  if (failed > 0) process.exitCode = 1;
}
