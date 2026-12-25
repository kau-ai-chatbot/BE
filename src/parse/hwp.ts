import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { env } from '../config/env.js';

const run = promisify(execFile);

export async function parseHwp(path: string): Promise<string> {
  const { stdout } = await run(env.PYTHON_BIN, ['scripts/hwp2txt.py', path], {
    env: { ...process.env, PYTHONUTF8: '1' },
    maxBuffer: 32 * 1024 * 1024,
    timeout: 60_000,
  });
  return stdout;
}
