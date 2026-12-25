import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { politeFetch } from './http.js';

const DIR = 'data/files';

/** 파일을 내려받아 로컬 경로를 돌려준다. 이미 받은 파일은 다시 요청하지 않는다. */
export async function download(url: string): Promise<string> {
  const name = createHash('sha256').update(url).digest('hex').slice(0, 24);
  const path = join(DIR, name + extname(new URL(url).pathname).toLowerCase());
  if (existsSync(path)) return path;
  const data = await politeFetch(url, async (res) => Buffer.from(await res.arrayBuffer()));
  await mkdir(DIR, { recursive: true });
  // 쓰다가 끊긴 파일을 정상 파일로 오해하지 않도록 이름을 나중에 바꾼다.
  await writeFile(`${path}.part`, data);
  await rename(`${path}.part`, path);
  return path;
}
