import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkDate } from '../src/ingest/facts.js';

test('원문에 있는 날짜만 받아들인다', () => {
  const cases: [string, string][] = [
    ['2026-12-18T23:59', '2026. 12. 18.(금) 23:59까지'], ['2026-12-18', '~12/18(금)'], ['2026-12-18', '12월 18일까지'],
    ['2026-12-18', '2026-12-18'], ['2027-01-11T16:00', '2027.01.07.(목) ~ 11(월) 09:00~16:00'], ['2027-01-04', "'27. 1. 4.(월)"],
  ];
  for (const [value, source] of cases) assert.equal(checkDate(value, source), value, source);
  assert.equal(checkDate('2026-12-20', '2026. 12. 18.까지'), null);
  assert.equal(checkDate('2026-12-01', '2026. 12. 18.까지'), null);
  assert.equal(checkDate('2026-02-30', '2. 30.'), null);
  assert.equal(checkDate('12월 18일', '12월 18일'), null);
  assert.equal(checkDate(null, '12월 18일'), null);
});
