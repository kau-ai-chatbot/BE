import type { Row } from './answer.js';

type FactRow = Pick<Row, 'applyStart' | 'applyEnd' | 'method'>;

/** 신청 기간이나 방법이 답에 있어야 하는 질문인지 본다. 신청 학점, 지원 금액처럼 값을 묻는 질문은 뺀다. */
export function asksApplication(question: string): boolean {
  return /신청|접수|모집|응모|공모|참가|지원|마감/.test(question) && !/학점|금액|지원금|얼마/.test(question);
}

const DATE = /(\d{1,2})\s?월\s?(\d{1,2})\s?일|(?<![\d.\/-])(?:\d{4}\s?[.\/-]\s?)?(\d{1,2})\s?[.\/-]\s?(\d{1,2})(?![\d:])/g;
const TIME = /\d{1,2}:\d{2}|\d{1,2}\s?시(?!간)|자정|정오/;
/** 신청 경로. 같은 줄의 표현은 같은 뜻으로 본다. */
const CHANNELS = [
  /메일|@/, /구글\s?폼|설문|google\s?form|forms\.gle/i, /방문|사무실|\d+호/, /전화/,
  /시스템|포탈|포털|홈페이지|사이트|누리집|온라인|인터넷|https?:|링크|QR/i,
];

const monthDay = (iso: string) => `${Number(iso.slice(5, 7))}-${Number(iso.slice(8, 10))}`;

/**
 * 모델이 빠뜨린 마감일과 신청 방법을 DB 값으로 덧붙인다.
 * 답에 이미 다른 날짜나 경로가 있으면 원문을 따른 것일 수 있으므로 건드리지 않는다.
 */
export function completeAnswer(answer: string, question: string, used: FactRow[]): string {
  const [row] = used;
  // 여러 공지를 쓴 답에서는 어느 공지의 정보가 빠졌는지 알 수 없다.
  if (!row || used.length > 1 || !asksApplication(question)) return answer;

  const added: string[] = [];
  if (row.applyEnd) {
    const [date = '', time] = row.applyEnd.split('T');
    const [year, month, day] = date.split('-').map(Number);
    const body = answer.replace(/\d{1,2}월 \d{1,2}일 기준/g, '');
    const dates = [...body.matchAll(DATE)].map((m) => `${Number(m[1] ?? m[3])}-${Number(m[2] ?? m[4])}`);
    const others = dates.filter((d) => !row.applyStart || d !== monthDay(row.applyStart));
    // "1월 7일~11일"처럼 달을 생략한 마감일도 있는 것으로 본다.
    const hasDeadline = dates.includes(monthDay(date)) || new RegExp(`(?<!\\d)${day}\\s?일`).test(body);
    if (hasDeadline) {
      if (time && !TIME.test(body)) added.push(`마감 시각은 ${time}입니다.`);
    } else if (others.length === 0) {
      added.push(`신청 마감은 ${year}년 ${month}월 ${day}일${time ? ` ${time}` : ''}입니다.`);
    }
  }
  if (row.method) {
    const channels = CHANNELS.filter((c) => c.test(row.method!));
    if (channels.length > 0 && !CHANNELS.some((c) => c.test(answer))) added.push(`신청 방법: ${row.method}`);
  }
  return [answer, ...added].join(' ');
}
