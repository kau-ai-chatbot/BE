import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completeAnswer } from '../src/answer/complete.js';

const row = { applyStart: '2027-01-07T09:00', applyEnd: '2027-01-11T16:00', method: '학과 사무실에 방문해 제출' };
const q = '지금 신청할 수 있어?';

test('신청 질문에서 빠진 마감일과 방법을 DB 값으로 채운다', () => {
  assert.equal(
    completeAnswer('12월 28일 기준, 1월 7일 09:00부터 신청할 수 있습니다.', q, [row]),
    '12월 28일 기준, 1월 7일 09:00부터 신청할 수 있습니다. 신청 마감은 2027년 1월 11일 16:00입니다. 신청 방법: 학과 사무실에 방문해 제출',
  );
  assert.equal(completeAnswer('1월 11일까지 방문 신청합니다.', q, [row]), '1월 11일까지 방문 신청합니다. 마감 시각은 16:00입니다.');
  assert.match(completeAnswer('방문 신청합니다.', q, [{ ...row, applyEnd: '2027-01-11' }]), /1월 11일입니다\.$/);
});

test('이미 있거나 원문의 다른 날짜를 쓴 답은 그대로 둔다', () => {
  for (const answer of [
    '1월 7일~11일 16시까지 사무실에 방문합니다.', '2027.01.11 16:00까지 이메일로 냅니다.', '1/11 오후 4시까지 사무실에 냅니다.',
    '2027-01-07부터 2027-01-11 16:00까지 사무실에 냅니다.',
    '1월 20일 18:00까지 구글폼으로 신청합니다.',
  ]) assert.equal(completeAnswer(answer, q, [row]), answer);
});

test('신청 질문이 아니거나 근거 공지가 하나가 아니면 덧붙이지 않는다', () => {
  assert.equal(completeAnswer('19학점입니다.', '최대 몇 학점 신청할 수 있어?', [row]), '19학점입니다.');
  assert.equal(completeAnswer('본관입니다.', '교무팀 어디야?', [row]), '본관입니다.');
  assert.equal(completeAnswer('두 건입니다.', q, [row, row]), '두 건입니다.');
  assert.equal(completeAnswer('답', q, []), '답');
  assert.equal(completeAnswer('답', q, [{ applyStart: null, applyEnd: null, method: null }]), '답');
});
