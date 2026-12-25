import { mkdirSync, readFileSync } from 'node:fs';
import Database from 'better-sqlite3';

mkdirSync('data', { recursive: true });

export const db = new Database('data/kau.db');
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

const countStmt = db.prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM notices');

export function countNotices(): number {
  return countStmt.get()?.n ?? 0;
}
