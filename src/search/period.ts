/** "지금 신청할 수 있는 장학금"처럼 접수 중인 공지만 찾는 질문인지 판단한다. */
export function asksOpenNow(question: string): boolean {
  if (/(신청|접수|지원|참여|참가)\s?(가능한|할\s?수\s?있는)(?!\s?학점)|(모집|접수|신청)\s?중/.test(question)) return true;
  return /현재|지금|요즘|오늘|이번\s?주/.test(question) && /신청|접수|모집|지원|참가|참여|공모|장학|대회/.test(question);
}

/** KST 기준 현재 시각을 facts와 같은 형식(YYYY-MM-DDTHH:MM)으로 만든다. 문자열로 비교할 수 있다. */
export function nowKst(now: Date): string {
  return now.toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).replace(' ', 'T').slice(0, 16);
}

/** 마감이 지나지 않았는지 본다. 시각이 없는 마감일은 그날 끝까지다. 곧 시작하는 신청도 남기고, 시작일은 답변할 때 판단한다. */
export function isOpen(applyEnd: string | null, now: Date): boolean {
  return applyEnd !== null && nowKst(now) <= (applyEnd.length === 10 ? `${applyEnd}T23:59` : applyEnd);
}

/** 접수 상태. 날짜 비교를 모델에 맡기지 않으려고 코드로 계산한다. 마감일을 모르면 null이다. */
export function periodState(applyStart: string | null, applyEnd: string | null, now: Date): 'upcoming' | 'open' | 'closed' | null {
  if (applyStart && nowKst(now) < applyStart) return 'upcoming';
  if (!applyEnd) return null;
  return isOpen(applyEnd, now) ? 'open' : 'closed';
}

const STATE_NAMES = { upcoming: '접수 시작 전', open: '접수 중', closed: '마감됨' };

export function periodStatus(applyStart: string | null, applyEnd: string | null, now: Date): string | null {
  const state = periodState(applyStart, applyEnd, now);
  return state && STATE_NAMES[state];
}
