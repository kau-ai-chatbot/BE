import { GoogleGenAI } from '@google/genai';
import sharp from 'sharp';
import { env } from '../config/env.js';

const PROMPT = `대학 공지 이미지의 글자를 그대로 옮겨 적으세요.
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

export async function readImage(png: Buffer): Promise<string> {
  client ??= new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  const res = await client.models.generateContent({
    model: env.OCR_MODEL,
    contents: [{ inlineData: { mimeType: 'image/png', data: png.toString('base64') } }, { text: PROMPT }],
    config: { temperature: 0, abortSignal: AbortSignal.timeout(60_000) },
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
