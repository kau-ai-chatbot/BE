import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toAnswer } from '../src/answer/answer.js';
import { NOT_FOUND, todayKst, userPrompt } from '../src/answer/prompt.js';
import { buildApp } from '../src/app.js';

const app = await buildApp({
  logger: false,
  answer: async (q) => {
    if (q === '오류') throw new Error('실패');
    return { answer: `답: ${q}`, sources: ['https://www.kau.ac.kr/x'] };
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
