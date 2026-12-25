import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectItems, parseList, type ListItem } from '../src/crawler/list.js';
import { parsePost } from '../src/crawler/post.js';

const row = (first: string, seq: number, title: string, date: string) => `
  <tr><td>${first}</td><td class="tit">
    <a href="../kaulife/acdnoti.php?code=s1201&page=2&mode=read&seq=${seq}">${title}
      <ul class="post_info"><li class="writer">교무팀</li><li class="date">${date}</li></ul></a>
  </td><td>교무팀</td><td>${date}</td></tr>`;

test('목록에서 seq, 제목, 등록일, 고정 여부를 읽는다', () => {
  const html = `<table><tr><th>번호</th></tr>${row('<img alt="공지">', 10, '고정 글', '2021-01-01')}${row('2470', 20, '일반 글', '2026-12-11')}</table>`;
  assert.deepEqual(parseList(html), [
    { seq: '10', title: '고정 글', postedAt: '2021-01-01', pinned: true },
    { seq: '20', title: '일반 글', postedAt: '2026-12-11', pinned: false },
  ]);
});

const item = (seq: number, postedAt = '2026-12-01', pinned = false): ListItem => ({
  seq: String(seq), title: '', postedAt, pinned,
});
const collect = (pages: ListItem[][], known: number[], stopAfterKnown = 2) =>
  collectItems({
    fetchPage: async (p) => pages[p - 1] ?? [],
    isKnown: (seq) => known.includes(Number(seq)),
    oldest: '2026-01-01',
    stopAfterKnown,
  }).then((items) => items.map((i) => Number(i.seq)));

test('저장된 고정 글이 한 페이지를 채워도 다음 페이지의 새 글을 찾는다', async () => {
  const pages = [[1, 2, 3].map((n) => item(n, '2020-01-01', true)), [item(9), item(8), item(7), item(6)]];
  assert.deepEqual(await collect(pages, [1, 2, 3, 8, 7, 6]), [1, 2, 3, 9, 8, 7]);
});

test('기간보다 오래된 일반 글에서 멈춘다', async () => {
  assert.deepEqual(await collect([[item(3), item(2, '2025-12-31'), item(1)]], []), [3]);
});

test('마지막 페이지가 반복되어도 끝난다', async () => {
  const last = [item(2), item(1)];
  assert.deepEqual(await collect([last, last, last], []), [2, 1]);
});

test('첫 페이지가 비어 있으면 오류로 알린다', async () => {
  await assert.rejects(collect([], []));
});

test('글에서 본문, 링크 주소, 표, 첨부를 추출한다', () => {
  const html = `<div class="view"><div class="view_header"><h4>공모전 안내</h4><ul>
    <li class="date"><span>작성일</span>2026-12-04</li><li class="writer"><span>작성자</span>전략기획팀</li>
    <li class="attatch"><span>첨부</span><a href='../upfile/a.hwp' download='양식.hwp'>양식.hwp</a><a href='../upfile/b.pdf' download='안내.pdf'>안내.pdf</a></li></ul></div>
    <div class="view_conts"><p>마감:&nbsp;<b>12월
      18일</b> 23:59</p><p><a href="https://forms.gle/x">신청하기</a></p>
      <table><tr><td><p>구분</p></td><td><p>일정</p><p>비고</p></td></tr><tr><td>접수</td><td>12.18</td></tr></table></div></div>`;
  const post = parsePost(html, 'https://www.kau.ac.kr/kaulife/notice.php?seq=1');
  assert.equal(post.writer, '전략기획팀');
  assert.equal(post.postedAt, '2026-12-04');
  assert.match(post.bodyText, /^마감: 12월 18일 23:59\n신청하기 \(https:\/\/forms\.gle\/x\)\n/);
  assert.match(post.bodyText, /구분 \| 일정 비고 \|\n접수 \| 12\.18 \|/);
  assert.deepEqual(post.attachments, [
    { filename: '양식.hwp', url: 'https://www.kau.ac.kr/upfile/a.hwp' },
    { filename: '안내.pdf', url: 'https://www.kau.ac.kr/upfile/b.pdf' },
  ]);
});

test('글 형식이 다르면 오류로 알린다', () => {
  assert.throws(() => parsePost('<html></html>', 'https://www.kau.ac.kr/'));
});
