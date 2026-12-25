import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { env } from '../config/env.js';

mkdirSync(dirname(env.DB_PATH), { recursive: true });

export const db = new Database(env.DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

const countStmt = db.prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM notices');

export function countNotices(): number {
  return countStmt.get()?.n ?? 0;
}
