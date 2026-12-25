import { extname } from 'node:path';
import { env } from '../config/env.js';
import { isTransient } from '../config/gemini.js';
import { download } from '../crawler/attachments.js';
import { db } from '../db/db.js';
import { parseHangul } from '../parse/hangul.js';
import { ocrImage, ocrPdf } from '../parse/ocr.js';
import { parsePdf } from '../parse/pdf.js';

/** 본문이 이보다 짧으면 이미지로만 올린 공지로 보고 이미지의 글자를 읽는다. */
const SHORT_BODY = 80;

const parsers: Record<string, (path: string) => Promise<string>> = {
  '.pdf': readPdf,
  '.hwpx': parseHangul,
  '.hwp': parseHangul,
};

/** 한 쪽 평균 글자 수가 이보다 적으면 내용이 이미지로 들어간 PDF로 본다. */
const SPARSE_PAGE = 100;

/** 스캔본이나 포스터처럼 글자 정보가 거의 없는 PDF는 OCR로 읽고, 더 많이 읽힌 쪽을 쓴다. */
async function readPdf(path: string): Promise<string> {
  const { text, pages } = await parsePdf(path);
  const found = text.trim().length;
  if (found >= pages * SPARSE_PAGE || !env.GEMINI_API_KEY) return text;
  try {
    const read = await ocrPdf(path, pages);
    return read.trim().length > found ? read : text;
  } catch (err) {
    if (found === 0 || isTransient(err)) throw err;
    return text;
  }
}

interface Row {
  id: number;
  notice_id: number;
  url: string;
  kind: 'file' | 'image';
  body_length: number;
}

const pendingStmt = db.prepare<[], Row>(`
  SELECT a.id, a.notice_id, a.url, a.kind, length(coalesce(n.body_text, '')) AS body_length
  FROM attachments a JOIN notices n ON n.id = a.notice_id
  WHERE a.status = 'pending' ORDER BY n.posted_at DESC, a.id
`);
const updateStmt = db.prepare('UPDATE attachments SET status = ?, text = ? WHERE id = ?');
const clearFactsStmt = db.prepare('DELETE FROM facts WHERE notice_id = ?');
const clearChunksStmt = db.prepare('DELETE FROM chunks WHERE notice_id = ?');

export function normalize(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u200b\ufeff]/g, '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 대기 중인 첨부와 본문 이미지에서 글자를 추출한다. 다운로드·OCR 오류는 다음 실행 때 다시 시도한다. */
export async function processAttachments(): Promise<void> {
  const count = { done: 0, failed: 0, skipped: 0, retryLater: 0, ocrWaiting: 0 };
  for (const row of pendingStmt.all()) {
    const parse = parsers[extname(new URL(row.url).pathname).toLowerCase()];
    if (row.kind === 'image' ? row.body_length >= SHORT_BODY : !parse) {
      updateStmt.run('skipped', null, row.id);
      count.skipped++;
      continue;
    }
    if (row.kind === 'image' && !env.GEMINI_API_KEY) {
      count.ocrWaiting++;
      continue;
    }

    let path: string;
    try {
      path = await download(row.url);
    } catch (err) {
      count.retryLater++;
      console.error(`[첨부] 다운로드 실패 id=${row.id} ${row.url}:`, err);
      continue;
    }

    try {
      const text = normalize(await (row.kind === 'image' ? ocrImage(path) : parse!(path)));
      if (!text) throw new Error('추출된 글자가 없습니다');
      updateStmt.run('done', text, row.id);
      // 첨부가 늦게 추출된 공지는 조각과 정리 정보를 다시 만든다.
      clearChunksStmt.run(row.notice_id);
      clearFactsStmt.run(row.notice_id);
      count.done++;
    } catch (err) {
      const retry = isTransient(err);
      if (!retry) updateStmt.run('failed', null, row.id);
      count[retry ? 'retryLater' : 'failed']++;
      console.error(
        `[첨부] ${retry ? '일시 오류' : '추출 실패'} id=${row.id} ${row.url}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  console.log(
    `[첨부] 완료 ${count.done}, 추출 실패 ${count.failed}, 대상 아님 ${count.skipped}, ` +
      `다음에 재시도 ${count.retryLater}, OCR 키 대기 ${count.ocrWaiting}`,
  );
}
