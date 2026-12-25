import { ThinkingLevel } from '@google/genai';
import Groq from 'groq-sdk';
import { z } from 'zod';
import { env } from '../config/env.js';
import { gemini } from '../config/gemini.js';
import { SYSTEM_PROMPT } from './prompt.js';

const outputSchema = z.object({ answer: z.string().trim().min(1), used_ids: z.array(z.coerce.number().int()) });
export type LlmOutput = z.infer<typeof outputSchema>;

/** Groq는 이 값까지 분당 토큰 한도에 미리 넣어 계산하므로 필요한 만큼만 잡는다. */
const MAX_OUTPUT = 800;

const JSON_SCHEMA = {
  type: 'object',
  properties: {
    answer: { type: 'string' },
    used_ids: { type: 'array', items: { type: 'integer' } },
  },
  required: ['answer', 'used_ids'],
  additionalProperties: false,
};

let groq: Groq | undefined;

export async function askGroq(prompt: string, timeoutMs: number, model = env.ANSWER_MODEL): Promise<LlmOutput> {
  if (!env.GROQ_API_KEY) throw new Error('GROQ_API_KEY가 없습니다');
  // 한도에 걸렸을 때 기다리지 않고 바로 예비 모델로 넘어가도록 재시도를 끈다.
  groq ??= new Groq({ apiKey: env.GROQ_API_KEY, maxRetries: 0 });
  const res = await groq.chat.completions.create(
    {
      model,
      temperature: 0,
      reasoning_effort: 'low',
      max_completion_tokens: MAX_OUTPUT,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: prompt },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: JSON_SCHEMA } },
    },
    { signal: AbortSignal.timeout(timeoutMs) },
  );
  return parse(res.choices[0]?.message.content);
}

export async function askGemini(prompt: string, timeoutMs: number): Promise<LlmOutput> {
  if (!env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY가 없습니다');
  const res = await gemini().models.generateContent({
    model: env.FALLBACK_MODEL,
    contents: prompt,
    config: {
      systemInstruction: SYSTEM_PROMPT,
      temperature: 0,
      maxOutputTokens: MAX_OUTPUT,
      thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      responseMimeType: 'application/json',
      responseJsonSchema: JSON_SCHEMA,
      abortSignal: AbortSignal.timeout(timeoutMs),
    },
  });
  return parse(res.text);
}

function parse(text: string | null | undefined): LlmOutput {
  return outputSchema.parse(JSON.parse(text ?? ''));
}
