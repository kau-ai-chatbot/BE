import { createHash } from 'node:crypto';
import type { Post } from '../crawler/post.js';
import { db } from './db.js';

const findStmt = db.prepare<[string, string], { id: number; content_hash: string }>(
  'SELECT id, content_hash FROM notices WHERE board = ? AND seq = ?',
);
const upsertStmt = db.prepare<Record<string, string | null>, { id: number }>(`
  INSERT INTO notices (board, seq, title, writer, posted_at, url, body_text, content_hash, crawled_at)
  VALUES (@board, @seq, @title, @writer, @postedAt, @url, @bodyText, @hash, @crawledAt)
  ON CONFLICT (board, seq) DO UPDATE SET
    title = excluded.title, writer = excluded.writer, posted_at = excluded.posted_at,
    url = excluded.url, body_text = excluded.body_text,
    content_hash = excluded.content_hash, crawled_at = excluded.crawled_at
  RETURNING id
`);
const clearStmts = ['attachments', 'facts', 'chunks'].map((table) =>
  db.prepare(`DELETE FROM ${table} WHERE notice_id = ?`),
);
const attachStmt = db.prepare('INSERT INTO attachments (notice_id, filename, url) VALUES (?, ?, ?)');

export type SaveResult = 'new' | 'changed' | 'unchanged';

export function isKnown(board: string, seq: string): boolean {
  return findStmt.get(board, seq) !== undefined;
}

/** 내용이 바뀐 글은 첨부·facts·chunks를 지운다. 이후 단계는 이 값이 없는 글을 다시 처리한다. */
export const saveNotice = db.transaction(
  (board: string, seq: string, url: string, post: Post): SaveResult => {
    const hash = createHash('sha256').update(JSON.stringify(post)).digest('hex');
    const existing = findStmt.get(board, seq);
    if (existing?.content_hash === hash) return 'unchanged';

    const { attachments, ...fields } = post;
    const { id } = upsertStmt.get({
      ...fields, board, seq, url, hash, crawledAt: new Date().toISOString(),
    })!;
    for (const stmt of clearStmts) stmt.run(id);
    for (const a of attachments) attachStmt.run(id, a.filename, a.url);
    return existing ? 'changed' : 'new';
  },
);
