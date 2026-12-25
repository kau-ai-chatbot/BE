import { open } from 'node:fs/promises';
import { parseHwp } from './hwp.js';
import { parseHwpx } from './hwpx.js';

/** 확장자가 실제 형식과 다른 파일이 있어 내용으로 구분한다. HWPX는 ZIP이라 PK로 시작한다. */
export async function parseHangul(path: string): Promise<string> {
  const file = await open(path);
  try {
    const { buffer } = await file.read(Buffer.alloc(2), 0, 2, 0);
    return await (buffer.toString('latin1') === 'PK' ? parseHwpx(path) : parseHwp(path));
  } finally {
    await file.close();
  }
}
