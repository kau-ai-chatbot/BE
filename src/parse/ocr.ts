import { readFile } from 'node:fs/promises';
import { ApiError, GoogleGenAI } from '@google/genai';
import sharp from 'sharp';
import { env } from '../config/env.js';

const PROMPT = `대학 공지의 글자를 그대로 옮겨 적으세요.
- 보이는 글자만 적습니다. 요약, 해석, 설명, 추측을 하지 않습니다.
- 날짜, 시각, 전화번호, 금액, URL은 한 글자도 바꾸지 않습니다.
- 표는 한 행을 한 줄로 쓰고 칸을 " | "로 나눕니다.
- 읽을 수 없는 글자는 [판독불가]로 적습니다.
- 글자가 없으면 아무것도 출력하지 않습니다.`;

/** Gemini가 GIF를 받지 않는 경우가 있어 형식을 PNG로 통일한다. */
export function toPng(path: string): Promise<Buffer> {
  return sharp(path)
    .flatten({ background: '#ffffff' })
    .resize({ width: 3000, height: 3000, fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer();
}

let client: GoogleGenAI | undefined;

export async function ocrImage(path: string): Promise<string> {
  return ocr('image/png', await toPng(path), PROMPT);
}

/** 쪽수를 알려 주지 않으면 표지만 읽고 끝내는 경우가 있어, 쪽 번호를 받아 빠진 쪽이 없는지 확인한다. */
export async function ocrPdf(path: string, pages: number): Promise<string> {
  const prompt = `${PROMPT}
- 이 PDF는 모두 ${pages}쪽입니다. 1쪽부터 ${pages}쪽까지 빠짐없이 옮겨 적습니다.
- 각 쪽을 시작할 때 [[쪽 번호]]를 한 줄로 적습니다. 예: [[1]]
- 글자가 없는 쪽은 번호만 적습니다.`;
  return stripPageMarks(await ocr('application/pdf', await readFile(path), prompt), pages);
}

export function stripPageMarks(text: string, pages: number): string {
  const seen = new Set([...text.matchAll(/\[\[(\d+)\]\]/g)].map((m) => Number(m[1])));
  const missing = Array.from({ length: pages }, (_, i) => i + 1).filter((n) => !seen.has(n));
  if (missing.length > 0) throw new Error(`OCR에서 빠진 쪽이 있습니다: ${missing.join(', ')}`);
  return text.replace(/\[\[\d+\]\]/g, '');
}

/** 한도 초과나 서버 혼잡처럼 나중에 다시 하면 풀릴 수 있는 오류인지 구분한다. */
export function isTransient(err: unknown): boolean {
  if (err instanceof ApiError) return err.status === 429 || err.status >= 500;
  if (!(err instanceof Error)) return false;
  return err.name === 'TimeoutError' || err.name === 'AbortError' || /fetch failed/.test(err.message);
}

async function ocr(mimeType: string, data: Buffer, prompt: string): Promise<string> {
  client ??= new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  const res = await client.models.generateContent({
    model: env.OCR_MODEL,
    contents: [{ inlineData: { mimeType, data: data.toString('base64') } }, { text: prompt }],
    config: { temperature: 0, abortSignal: AbortSignal.timeout(180_000) },
  });
  const reason = res.candidates?.[0]?.finishReason;
  // 중간에 잘린 결과를 저장하면 날짜가 빠진 공지가 된다.
  if (reason !== 'STOP') throw new Error(`OCR이 끝까지 진행되지 않았습니다: ${reason ?? '응답 없음'}`);
  return cleanOcr(res.text ?? '');
}

/** 모델이 표에 섞어 쓰는 HTML 줄바꿈과 마크다운 구분선을 없앤다. */
export function cleanOcr(text: string): string {
  return text.replace(/<br\s*\/?>/gi, ' ').replace(/^[ |:-]*-{3,}[ |:-]*\|[ |:-]*\n/gm, '');
}
