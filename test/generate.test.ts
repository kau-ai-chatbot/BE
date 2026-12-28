import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generate } from '../src/answer/answer.js';

const request = { prompt: '질문', web: false };
const limited = (seconds: string) => Object.assign(new Error('한도'), { status: 429, headers: new Headers({ 'retry-after': seconds }) });

/** 모델별로 차례대로 돌려줄 결과를 정하고, 호출 순서를 기록한다. */
async function run(deadlineMs: number, main: (Error | string)[], backup: Error | string) {
  const calls: string[] = [];
  const model = (name: string, results: (Error | string)[]): Parameters<typeof generate>[2] => [name, async () => {
    calls.push(name);
    const result = results.length > 1 ? results.shift()! : results[0]!;
    if (result instanceof Error) throw result;
    return { answer: result, used_ids: [1] };
  }];
  const output = await generate(request, Date.now() + deadlineMs, model('주력', main), model('대체', [backup]), model('예비', ['예비 답']));
  return { answer: output?.answer, calls };
}

test('주력 모델의 한도가 곧 풀리면 기다렸다가 다시 부른다', async () => {
  const { answer, calls } = await run(8_000, [limited('0.05'), '주력 답'], new Error('혼잡'));
  assert.equal(answer, '주력 답');
  assert.deepEqual(calls, ['주력', '대체', '주력']);
});

test('오래 걸리거나 한도 문제가 아니면 바로 예비 모델을 쓴다', async () => {
  for (const err of [limited('60'), new Error('연결 실패')]) {
    const { answer, calls } = await run(8_000, [err], new Error('혼잡'));
    assert.equal(answer, '예비 답');
    assert.deepEqual(calls, ['주력', '대체', '예비']);
  }
  assert.deepEqual((await run(8_000, [limited('0.05')], '대체 답')).calls, ['주력', '대체']);
  assert.deepEqual((await run(8_000, [limited('0.05')], new Error('혼잡'))).calls, ['주력', '대체', '주력', '예비']);
});
