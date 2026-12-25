import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { env } from '../config/env.js';

mkdirSync(dirname(env.DB_PATH), { recursive: true });

export const db = new Database(env.DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
// 임베딩이 필수였던 초기 chunks 테이블은 비어 있을 때만 새 구조로 바꾼다.
const oldChunks = db.pragma('table_info(chunks)') as { name: string }[];
if (oldChunks.length > 0 && !oldChunks.some((c) => c.name === 'ord')) {
  const { n } = db.prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM chunks').get()!;
  if (n === 0) db.exec('DROP TABLE chunks');
}
db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

// 컬럼이 추가되기 전에 만든 DB를 다시 수집하지 않고 이어서 쓴다.
const columns = db.pragma('table_info(attachments)') as { name: string }[];
if (!columns.some((c) => c.name === 'status')) {
  db.exec(`ALTER TABLE attachments ADD COLUMN kind TEXT NOT NULL DEFAULT 'file';
           ALTER TABLE attachments ADD COLUMN status TEXT NOT NULL DEFAULT 'pending';`);
}

const countStmt = db.prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM notices');

export function countNotices(): number {
  return countStmt.get()?.n ?? 0;
}
