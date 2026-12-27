import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitText } from '../src/ingest/chunk.js';
import { DIMENSIONS } from '../src/ingest/embed.js';
import { SearchIndex } from '../src/search/index.js';
import { stripFiller, tokenize } from '../src/search/keyword.js';
import { asksOpenNow, isOpen, periodStatus } from '../src/search/period.js';
import { rank, titleFamily } from '../src/search/retrieve.js';

test('조각은 800자를 넘지 않고 내용을 잃지 않는다', () => {
  const lines = Array.from({ length: 60 }, (_, i) => `${i}번 항목 ${'가나다 '.repeat(i % 9)}`.trim());
  const text = [...lines, '긴줄 '.repeat(600).trim()].join('\n');
  const chunks = splitText(text);
  assert.ok(chunks.every((c) => c.length <= 800));
  const compact = (s: string) => s.replace(/\s/g, '');
  assert.equal(compact(chunks.join('')), compact(text));
});

test('빈 표 칸을 줄인다', () => {
  assert.deepEqual(splitText('성명 | | | 학번 |\n| | | |\n끝'), ['성명 | 학번 |\n끝']);
});

test('띄어쓰기가 달라도 같은 토큰이 겹친다', () => {
  assert.deepEqual(tokenize('전과신청 AI 2027'), ['전과', '과신', '신청', 'ai', '2027']);
});

const vector = (i: number) => {
  const v = new Float32Array(DIMENSIONS);
  v[i] = 1;
  return v;
};
const notices = [
  { id: 1, title: '전과 신청 안내', postedAt: '2026-12-02' },
  { id: 2, title: '장학금 안내', postedAt: '2026-12-02' },
  { id: 3, title: '스피치 클리닉 모집', postedAt: '2026-05-01' },
  { id: 4, title: '스피치 클리닉 모집', postedAt: '2026-11-01' },
];
const chunks = [
  { noticeId: 1, text: '전과 신청 기간' },
  { noticeId: 1, text: '전과 신청 서류' },
  { noticeId: 2, text: '성적 우수자 대상' },
  { noticeId: 3, text: '스피치 클리닉 참여자' },
  { noticeId: 4, text: '스피치 클리닉 참여자' },
];
const vectors = new Float32Array(chunks.length * DIMENSIONS);
[0, 0, 1].forEach((axis, doc) => vectors.set(vector(axis), doc * DIMENSIONS));
const withPeriod = <T,>(n: T, applyEnd: string | null = null) => ({ ...n, applyEnd });
const index = new SearchIndex(notices.map((n) => withPeriod(n)), chunks, vectors);
const options = { now: new Date('2026-12-25') };
const ids = (q: string, v: Float32Array | null = null) => rank(index, q, v, options).map((r) => r.noticeId);

test('임베딩 없이 키워드만으로도 찾는다', () => {
  assert.equal(ids('전과 신청 언제까지야?')[0], 1);
});

test('의미 검색은 임베딩이 없는 조각을 결과에 넣지 않는다', () => {
  assert.deepEqual(index.semantic(vector(1), 5).map((h) => h.doc), [2]);
});

test('단어가 겹치지 않아도 의미 검색으로 찾는다', () => {
  assert.equal(ids('등록금 지원', vector(1))[0], 2);
});

test('의미가 맞는 글이 키워드만 우연히 겹친 글보다 앞선다', () => {
  assert.equal(ids('스피치 신청', vector(1))[0], 2);
});

test('같은 공지의 조각을 하나로 묶는다', () => {
  assert.equal(rank(index, '전과 신청', vector(0), options)[0]?.chunks.length, 2);
});

test('같은 이름의 공지는 최신 글이 앞선다', () => {
  assert.deepEqual(ids('스피치 클리닉').slice(0, 2), [4, 3]);
});

test('물음말만 빼고 찾을 말은 남긴다', () => {
  assert.equal(stripFiller('전과 신청 언제까지야?').replace(/[\s?]+/g, ' ').trim(), '전과 신청');
  assert.equal(stripFiller('뭐 있어?'), '뭐 있어?');
});

test('학교 이름만 다른 공지는 두 개까지만 넣는다', () => {
  const list = ['가대', '나대', '다대', '라대'].map((s, i) => ({ id: i + 1, title: `2026 동계 계절학기 학점교류(${s})`, postedAt: '2026-11-01' }));
  list.push({ id: 5, title: '[2026 동계] 겨울 계절학기 실시 안내', postedAt: '2026-10-29' });
  const docs = list.map((n) => ({ noticeId: n.id, text: n.title }));
  const found = rank(new SearchIndex(list.map((n) => withPeriod(n)), docs, new Float32Array(docs.length * DIMENSIONS)), '계절학기', null, options);
  assert.equal(found.length, 3);
  assert.ok(found.some((f) => f.noticeId === 5));
  assert.equal(titleFamily('2026학년도 1학기 안내(가대)'), titleFamily('2027학년도 2학기 안내(나대)'));
});

test('관련 조각이 뒤에 있어도 첫 조각을 함께 넣는다', () => {
  const list = [{ id: 1, title: '안내', postedAt: '2026-12-01' }];
  const docs = ['신청 기간 12월', '유의사항', '환불 규정'].map((text) => ({ noticeId: 1, text }));
  const [found] = rank(new SearchIndex(list.map((n) => withPeriod(n)), docs, new Float32Array(docs.length * DIMENSIONS)), '환불', null, options);
  assert.deepEqual(found?.chunks.map((c) => c.order), [0, 2]);
});

test('접수 중인 공지를 묻는 질문만 골라낸다', () => {
  for (const q of ['일반공지에서 현재 신청 가능한 교내 공모전 알려줘', '지금 신청할 수 있는 장학금 뭐 있어?', '모집 중인 프로그램'])
    assert.equal(asksOpenNow(q), true, q);
  for (const q of ['2학기 수강신청은 보통 몇 학점까지 가능해?', '전과 신청 언제까지야?', '지금 성적 확인 돼?', '신청 가능한 학점은?'])
    assert.equal(asksOpenNow(q), false, q);
});

test('마감 시각은 한국 시간으로 비교한다', () => {
  const at = (iso: string) => new Date(iso);
  assert.equal(isOpen('2026-12-18T17:00', at('2026-12-18T07:59:00Z')), true);
  assert.equal(isOpen('2026-12-18T17:00', at('2026-12-18T08:01:00Z')), false);
  assert.equal(isOpen('2026-12-18', at('2026-12-18T14:00:00Z')), true);
  assert.equal(isOpen('2026-12-18', at('2026-12-18T15:01:00Z')), false);
  assert.equal(isOpen(null, at('2026-12-18T14:00:00Z')), false);
});

test('접수 중을 묻는 질문에는 마감된 공지를 넣지 않는다', () => {
  const list = [
    withPeriod({ id: 1, title: '사진 공모전', postedAt: '2026-12-01' }, '2026-12-10'),
    withPeriod({ id: 2, title: '영상 공모전 안내', postedAt: '2026-12-01' }, '2026-12-31'),
  ];
  const docs = list.map((n) => ({ noticeId: n.id, text: n.title }));
  const small = new SearchIndex(list, docs, new Float32Array(docs.length * DIMENSIONS));
  assert.deepEqual(rank(small, '지금 신청 가능한 공모전', null, options).map((r) => r.noticeId), [2]);
  assert.equal(rank(small, '공모전 안내', null, options).length, 2);
});

test('접수 상태를 시작 전, 접수 중, 마감됨으로 나눈다', () => {
  const at = new Date('2026-12-26T03:00:00Z');
  assert.equal(periodStatus('2027-01-07T09:00', '2027-01-11T16:00', at), '접수 시작 전');
  assert.equal(periodStatus('2026-12-26', '2026-12-26', at), '접수 중');
  assert.equal(periodStatus(null, '2026-12-25', at), '마감됨');
  assert.equal(periodStatus('2026-12-01', null, at), null);
});

test('반복되는 공지는 가장 관련 있는 글과 최신 글을 함께 넣는다', () => {
  const list = [8, 9, 10, 11, 12].map((m) =>
    withPeriod({ id: m, title: `2026년 ${m}월 스피치 클리닉 모집`, postedAt: `2026-${String(m).padStart(2, '0')}-01` }),
  );
  // 오래된 글일수록 본문에 질문의 단어가 많다.
  const docs = list.map((n) => ({ noticeId: n.id, text: `${n.title} ${'스피치 클리닉 신청 '.repeat(13 - n.id)}` }));
  const small = new SearchIndex(list, docs, new Float32Array(docs.length * DIMENSIONS));
  const ids = rank(small, '스피치 클리닉 신청', null, options).map((r) => r.noticeId);
  assert.equal(ids.length, 2);
  assert.ok(ids.includes(12), `${ids}`);
  assert.ok(rank(small, '10월 스피치 클리닉', null, options).some((r) => r.noticeId === 10));
});
