import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toAnswer } from '../src/answer/answer.js';
import { NOT_FOUND, todayKst, userPrompt } from '../src/answer/prompt.js';
import { toWebAnswer } from '../src/answer/web.js';
import { buildApp } from '../src/app.js';

const app = await buildApp({
  logger: false,
  answer: async (q) => {
    if (q === '오류') throw new Error('실패');
    return { answer: `답: ${q}`, sources: ['https://www.kau.ac.kr/x'] };
  },
  webAnswer: async (q) => {
    if (q === '오류') throw new Error('실패');
    return { type: 'text', message: q, tickets: [], sources: [] };
  },
});
const post = async (payload: string, type = 'application/json') => {
  const res = await app.inject({ method: 'POST', url: '/api/chat', payload, headers: { 'content-type': type } });
  return { status: res.statusCode, body: res.json() };
};

test('계약대로 answer, sources, gen_time만 돌려준다', async () => {
  const { status, body } = await post('{"question":" 전과 "}');
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body), ['answer', 'sources', 'gen_time']);
  assert.equal(body.answer, '답: 전과');
  assert.ok(Number.isInteger(body.gen_time));
});

test('잘못된 요청과 내부 오류에도 200과 정상 JSON으로 답한다', async () => {
  const cases: [string, string?][] = [
    ['{"question":""}'], ['{"question":123}'], ['{}'], ['null'], ['{깨진 JSON'], [''],
    ['질문', 'text/plain'], ['<a/>', 'application/xml'], ['{"question":"오류"}'],
    [`{"question":"${'가'.repeat(600_000)}"}`],
  ];
  for (const [payload, type] of cases) {
    const { status, body } = await post(payload, type);
    assert.equal(status, 200, payload.slice(0, 30));
    assert.equal(typeof body.answer, 'string');
    assert.deepEqual(body.sources, []);
    assert.ok(Number.isInteger(body.gen_time));
  }
});

test('출처는 DB에서 찾은 URL만 쓰고 없는 id는 버린다', () => {
  const urlOf = (id: number) => (id === 7 ? 'https://www.kau.ac.kr/7' : undefined);
  assert.deepEqual(toAnswer({ answer: '답', used_ids: [7, 7, 99] }, urlOf), { answer: '답', sources: ['https://www.kau.ac.kr/7'] });
  assert.deepEqual(toAnswer({ answer: '근거 없는 답', used_ids: [99] }, urlOf), { answer: NOT_FOUND, sources: [] });
  assert.deepEqual(toAnswer({ answer: NOT_FOUND, used_ids: [7] }, urlOf), { answer: NOT_FOUND, sources: [] });
});

test('전화번호와 날짜의 특수 하이픈을 일반 문자로 바꾼다', () => {
  const { answer } = toAnswer({ answer: '02\u2011300\u20110022, 2027\u201102\u201105\u202f까지', used_ids: [7] }, () => 'https://www.kau.ac.kr/7');
  assert.equal(answer, '02-300-0022, 2027-02-05 까지');
});

test('신청 방법과 조건은 답변 뒤에 붙이고, 못 찾은 답에는 붙이지 않는다', () => {
  const urlOf = () => 'https://www.kau.ac.kr/7';
  assert.equal(toAnswer({ answer: '접수 중입니다.', method: '메일로 냅니다.', conditions: '선착순 5명입니다.', used_ids: [7] }, urlOf).answer, '접수 중입니다. 메일로 냅니다. 선착순 5명입니다.');
  assert.equal(toAnswer({ answer: '접수 중입니다.', conditions: '', used_ids: [7] }, urlOf).answer, '접수 중입니다.');
  assert.equal(toAnswer({ answer: NOT_FOUND, conditions: '조건', used_ids: [7] }, urlOf).answer, NOT_FOUND);
});

test('프롬프트의 오늘 날짜는 한국 시간이다', () => {
  const now = new Date('2026-12-25T15:30:00Z');
  assert.equal(todayKst(now), '2026년 12월 26일 토요일');
  const notice = { id: 7, board: '학사공지', title: '전과', postedAt: '2026-12-02', chunks: ['[학사공지] 전과 (2026-12-02)\n본문'] };
  assert.match(userPrompt('질문?', [notice], now), /<공지 id="7">\n\[학사공지\] 전과 \(2026-12-02\)\n본문\n<\/공지>/);
});

test('시작일이 없으면 빈칸 대신 없다고 적어 모델이 지어내지 않게 한다', () => {
  const now = new Date('2026-12-26T03:00:00Z');
  const base = { id: 7, board: '일반공지', title: '클리닉', postedAt: '2026-12-15', chunks: ['본문'] };
  const text = userPrompt('질문?', [{ ...base, applyStart: null, applyEnd: '2026-12-30' }], now);
  assert.match(text, /신청 기간: 2026-12-30까지 \(시작일은 공지에 없음\) \(접수 중\)/);
  assert.doesNotMatch(userPrompt('질문?', [base], now), /신청 기간/);
});

test('웹 화면용 주소도 잘못된 요청과 오류에 200과 text로 답한다', async () => {
  const ask = async (payload: string, type = 'application/json') => {
    const res = await app.inject({ method: 'POST', url: '/api/chat/web', payload, headers: { 'content-type': type } });
    assert.equal(res.statusCode, 200);
    return res.json();
  };
  assert.deepEqual(await ask('{"question":" 전과 "}'), { type: 'text', message: '전과', tickets: [], sources: [] });
  for (const args of [['{깨진'], ['{}'], ['질문', 'text/plain'], ['{"question":"오류"}']] as [string, string?][]) {
    const body = await ask(...args);
    assert.deepEqual(Object.keys(body), ['type', 'message', 'tickets', 'sources']);
    assert.equal(body.type, 'text');
    assert.deepEqual([body.tickets, body.sources], [[], []]);
  }
});

test('신청 공지는 DB 값으로 카드를 만들고, 정보가 없으면 문장으로 답한다', () => {
  const now = new Date('2026-12-28T03:00:00Z');
  const answer = { answer: '답', sources: ['https://www.kau.ac.kr/1'] };
  const row = { seq: '1', title: '[학사] 전과', url: 'https://www.kau.ac.kr/1', applyStart: '2027-01-07T09:00', applyEnd: '2027-01-11T16:00', method: '방문', target: null };
  const empty = { ...row, applyStart: null, applyEnd: null, method: null };
  assert.deepEqual(toWebAnswer(answer, true, [row, empty], now), {
    type: 'tickets',
    message: '1건을 찾았어요.',
    tickets: [{
      id: '1', title: '[학사] 전과', status: 'upcoming', start_date: '2027-01-07', deadline: '2027-01-11',
      deadline_time: '16:00', deadline_label: '마감', target: null, method: '방문', url: 'https://www.kau.ac.kr/1',
    }],
  });
  const text = { type: 'text', message: '답', tickets: [], sources: answer.sources };
  assert.deepEqual(toWebAnswer(answer, false, [row], now), text);
  assert.deepEqual(toWebAnswer(answer, true, [empty], now), text);
  assert.equal(toWebAnswer({ answer: NOT_FOUND, sources: [] }, true, [row], now).type, 'text');
});
