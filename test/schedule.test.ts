import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { refresh } from '../src/schedule.js';

test('수집이 실패해도 색인을 갱신하고 예외를 던지지 않는다', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kau-'));
  const log = { infos: [] as string[], errors: 0, info(m: string) { this.infos.push(m); }, error() { this.errors++; } };
  let reloads = 0;
  try {
    for (const code of [0, 1]) {
      const script = join(dir, `exit${code}.mjs`);
      writeFileSync(script, `process.exit(${code})`);
      await refresh(log, { script, reload: () => reloads++ });
    }
    assert.deepEqual(log.infos, ['정기 수집 종료 (코드 0)', '정기 수집 종료 (코드 1)']);
    assert.equal(reloads, 2);
    await refresh(log, { script: join(dir, 'exit0.mjs'), reload: () => { throw new Error('색인 오류'); } });
    assert.equal(log.errors, 1);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
