import { extname } from 'node:path';
import { env } from '../config/env.js';
import { download } from '../crawler/attachments.js';
import { db } from '../db/db.js';
import { parseHwp } from '../parse/hwp.js';
import { parseHwpx } from '../parse/hwpx.js';
import { readImage, toPng } from '../parse/image.js';
import { parsePdf } from '../parse/pdf.js';

/** 본문이 이보다 짧으면 이미지로만 올린 공지로 보고 이미지의 글자를 읽는다. */
const SHORT_BODY = 80;

const parsers: Record<string, (path: string) => Promise<string>> = {
  '.pdf': parsePdf,
  '.hwpx': parseHwpx,
  '.hwp': parseHwp,
};

interface Row {
  id: number;
  url: string;
  kind: 'file' | 'image';
  body_length: number;
}

const pendingStmt = db.prepare<[], Row>(`
  SELECT a.id, a.url, a.kind, length(coalesce(n.body_text, '')) AS body_length
  FROM attachments a JOIN notices n ON n.id = a.notice_id
  WHERE a.status = 'pending' ORDER BY n.posted_at DESC, a.id
`);
const updateStmt = db.prepare('UPDATE attachments SET status = ?, text = ? WHERE id = ?');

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

    let read = () => parse!(path);
    if (row.kind === 'image') {
      try {
        const png = await toPng(path);
        const text = await readImage(png);
        read = async () => text;
      } catch (err) {
        count.retryLater++;
        console.error(`[첨부] OCR 실패 id=${row.id} ${row.url}:`, err);
        continue;
      }
    }

    try {
      const text = normalize(await read());
      if (!text) throw new Error('추출된 글자가 없습니다');
      updateStmt.run('done', text, row.id);
      count.done++;
    } catch (err) {
      updateStmt.run('failed', null, row.id);
      count.failed++;
      console.error(`[첨부] 추출 실패 id=${row.id} ${row.url}:`, err instanceof Error ? err.message : err);
    }
  }
  console.log(
    `[첨부] 완료 ${count.done}, 추출 실패 ${count.failed}, 대상 아님 ${count.skipped}, ` +
      `다음에 재시도 ${count.retryLater}, OCR 키 대기 ${count.ocrWaiting}`,
  );
}
