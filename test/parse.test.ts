import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import JSZip from 'jszip';
import { ApiError } from '@google/genai';
import sharp from 'sharp';
import { parsePost } from '../src/crawler/post.js';
import { parseHangul } from '../src/parse/hangul.js';
import { parseHwpx } from '../src/parse/hwpx.js';
import { isTransient, retryDelayMs } from '../src/config/gemini.js';
import { cleanOcr, stripPageMarks, toPng } from '../src/parse/ocr.js';

const dir = await mkdtemp(join(tmpdir(), 'kau-parse-'));

test('이미지로만 올린 공지에서 이미지 주소를 얻는다', () => {
  const html = `<div class="view_header"><h4>전과 안내</h4><ul><li class="date">2026-12-02</li></ul></div>
    <div class="view_conts"><p><img src="/upfile/a.gif" alt="안내001"><img src="data:image/png;base64,AA"></p></div>`;
  const post = parsePost(html, 'https://www.kau.ac.kr/kaulife/acdnoti.php?seq=1');
  assert.equal(post.bodyText, '');
  assert.deepEqual(post.images, [{ filename: '안내001', url: 'https://www.kau.ac.kr/upfile/a.gif' }]);
});

test('hwpx의 문단과 표를 구역 순서대로 추출한다', async () => {
  const p = (t: string) => `<hp:p><hp:run><hp:t>${t}</hp:t></hp:run></hp:p>`;
  const cell = (t: string) => `<hp:tc><hp:subList>${p(t)}</hp:subList></hp:tc>`;
  const section = (body: string) => `<?xml version="1.0"?><hs:sec xmlns:hs="s" xmlns:hp="p">${body}</hs:sec>`;
  const zip = new JSZip();
  zip.file('Contents/section10.xml', section(p('마지막')));
  zip.file('Contents/section2.xml', section(`<hp:p><hp:run><hp:tbl><hp:tr>${cell('접수')}${cell('12.18')}</hp:tr></hp:tbl></hp:run></hp:p>`));
  zip.file('Contents/section0.xml', section(p('안내')));
  const path = join(dir, 'a.hwpx');
  await writeFile(path, await zip.generateAsync({ type: 'nodebuffer' }));
  const lines = (await parseHwpx(path)).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  assert.deepEqual(lines, ['안내', '접수 | 12.18 |', '마지막']);
});

test('GIF를 PNG로 바꾼다', async () => {
  const path = join(dir, 'a.gif');
  await sharp({ create: { width: 20, height: 10, channels: 3, background: 'red' } }).gif().toFile(path);
  const meta = await sharp(await toPng(path)).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ['png', 20, 10]);
});

test('OCR 결과에서 표 구분선과 <br>만 없앤다', () => {
  assert.equal(cleanOcr('구분 | 기간\n---|---\n신청<br>기간 | 01.07 ~ 11\n- 다 음 -\n'), '구분 | 기간\n신청 기간 | 01.07 ~ 11\n- 다 음 -\n');
});

test('확장자가 .hwp여도 내용이 hwpx면 hwpx로 읽는다', async () => {
  const zip = new JSZip();
  zip.file('Contents/section0.xml', '<s xmlns:hp="p"><hp:p><hp:t>본문</hp:t></hp:p></s>');
  const path = join(dir, 'wrong.hwp');
  await writeFile(path, await zip.generateAsync({ type: 'nodebuffer' }));
  assert.equal((await parseHangul(path)).trim(), '본문');
});

test('서버 혼잡, 한도, 결제 오류만 나중에 다시 시도한다', () => {
  const status = (s: number) => isTransient(new ApiError({ message: 'x', status: s }));
  assert.deepEqual([503, 429, 402, 400].map(status), [true, true, true, false]);
  assert.equal(isTransient(new Error('추출된 글자가 없습니다')), false);
});

test('PDF OCR에서 빠진 쪽이 있으면 오류로 알린다', () => {
  assert.equal(stripPageMarks('[[1]]\n표지\n[[2]]\n본문', 2), '\n표지\n\n본문');
  assert.throws(() => stripPageMarks('[[1]]\n표지', 3), /2, 3/);
});

test('분당 한도는 기다리고 하루 한도는 멈춘다', () => {
  const quota = (id: string) =>
    new ApiError({ status: 429, message: `{"quotaId":"EmbedContent${id}","retryDelay":"16s"}` });
  assert.equal(retryDelayMs(quota('TokensPerMinute')), 17_000);
  assert.equal(retryDelayMs(quota('RequestsPerDay')), null);
});
