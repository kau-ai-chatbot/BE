import { boards } from '../config/boards.js';
import { db } from '../db/db.js';

const MAX = 800;
const MIN = 500;

/** 양식 파일의 빈 표 칸은 검색에 도움이 되지 않으므로 줄인다. */
function squeeze(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/\|(\s*\|)+/g, '|').trim())
    .filter((line) => /[^\s|]/.test(line))
    .join('\n');
}

/** 줄 단위로 모아 500~800자 조각을 만든다. 줄 하나가 너무 길면 문장이나 띄어쓰기에서 자른다. */
export function splitText(text: string): string[] {
  const pieces: string[] = [];
  for (const line of squeeze(text).split('\n')) {
    let rest = line;
    while (rest.length > MAX) {
      const head = rest.slice(0, MAX);
      const sentence = Math.max(head.lastIndexOf('. '), head.lastIndexOf('| '));
      const cut = sentence >= MIN ? sentence + 1 : head.lastIndexOf(' ') >= MIN ? head.lastIndexOf(' ') : MAX;
      pieces.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) pieces.push(rest);
  }

  const chunks: string[] = [];
  let current = '';
  for (const piece of pieces) {
    if (current && current.length + 1 + piece.length > MAX) {
      chunks.push(current);
      current = '';
    }
    current += (current && '\n') + piece;
  }
  if (current) chunks.push(current);
  return chunks;
}

interface NoticeRow {
  id: number;
  board: string;
  title: string;
  posted_at: string;
  body_text: string | null;
}

const targetStmt = db.prepare<[], NoticeRow>(`
  SELECT id, board, title, posted_at, body_text FROM notices n
  WHERE NOT EXISTS (SELECT 1 FROM chunks c WHERE c.notice_id = n.id)
`);
// 본문 이미지는 본문이나 다름없으므로 첨부보다 앞에 둔다.
const attachStmt = db.prepare<[number], { filename: string; text: string; kind: string }>(`
  SELECT filename, text, kind FROM attachments
  WHERE notice_id = ? AND status = 'done' ORDER BY kind = 'image' DESC, id
`);
const insertStmt = db.prepare('INSERT INTO chunks (notice_id, text, ord) VALUES (?, ?, ?)');

/** 조각이 없는 공지의 조각을 만든다. 내용이 바뀐 공지는 저장할 때 조각이 지워져 여기서 다시 만들어진다. */
export const buildChunks = db.transaction((): void => {
  const notices = targetStmt.all();
  let count = 0;
  for (const n of notices) {
    const board = boards.find((b) => b.id === n.board)?.name ?? n.board;
    const head = `[${board}] ${n.title} (${n.posted_at})`;
    const texts = splitText(n.body_text ?? '').map((t) => `${head}\n${t}`);
    for (const a of attachStmt.all(n.id)) {
      const label = a.kind === 'image' ? head : `${head}\n첨부: ${a.filename}`;
      texts.push(...splitText(a.text).map((t) => `${label}\n${t}`));
    }
    if (texts.length === 0) texts.push(head);
    texts.forEach((text, ord) => insertStmt.run(n.id, text, ord));
    count += texts.length;
  }
  console.log(`[조각] 공지 ${notices.length}개에서 ${count}개 생성`);
});
