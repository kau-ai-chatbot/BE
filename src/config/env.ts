import { existsSync } from 'node:fs';
import { z } from 'zod';

if (existsSync('.env')) process.loadEnvFile('.env');

const schema = z.object({
  PORT: z.coerce.number().int().default(8000),
  GROQ_API_KEY: z.string().default(''),
  GEMINI_API_KEY: z.string().default(''),
  ALLOWED_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
  CRAWL_DELAY_MS: z.coerce.number().int().min(0).default(1500),
  TZ: z.string().default('Asia/Seoul'),
});

export const env = schema.parse(process.env);

// 날짜 계산은 KST 기준이다. .env가 없어도 적용되도록 직접 지정한다.
process.env.TZ = env.TZ;
