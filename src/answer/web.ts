import { periodState } from '../search/period.js';
import type { Answer, Row } from './answer.js';

export interface Ticket {
  id: string;
  title: string;
  status: 'open' | 'upcoming' | 'closed' | null;
  start_date: string | null;
  deadline: string | null;
  deadline_time: string | null;
  deadline_label: '마감';
  target: string | null;
  method: string | null;
  url: string;
}

export type WebAnswer =
  | { type: 'tickets'; message: string; tickets: Ticket[] }
  | { type: 'text'; message: string; tickets: []; sources: string[] };

type TicketRow = Pick<Row, 'seq' | 'title' | 'url' | 'applyStart' | 'applyEnd' | 'method' | 'target'>;

function toTicket(row: TicketRow, now: Date): Ticket {
  const [deadline = null, time = null] = row.applyEnd?.split('T') ?? [];
  return {
    id: row.seq,
    title: row.title,
    status: periodState(row.applyStart, row.applyEnd, now),
    start_date: row.applyStart?.slice(0, 10) ?? null,
    deadline,
    deadline_time: time,
    deadline_label: '마감',
    target: row.target,
    method: row.method,
    url: row.url,
  };
}

/** 카드로 보여줄 질문이어도 신청 정보가 있는 공지가 없으면 빈 카드 대신 문장으로 답한다. */
export function toWebAnswer(answer: Answer, asTickets: boolean, used: TicketRow[], now = new Date()): WebAnswer {
  const rows = used.filter((r) => r.applyStart || r.applyEnd || r.method);
  if (asTickets && answer.sources.length > 0 && rows.length > 0) {
    return { type: 'tickets', message: `${rows.length}건을 찾았어요.`, tickets: rows.map((r) => toTicket(r, now)) };
  }
  return { type: 'text', message: answer.answer, tickets: [], sources: answer.sources };
}
