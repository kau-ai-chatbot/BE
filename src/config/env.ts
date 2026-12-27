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
  /** 정기 수집 시각(KST). 비우면 하지 않는다. */
  CRAWL_CRON: z.string().trim().default('0 6 * * *'),
  /** 최초 수집 때 거슬러 올라갈 기간. 고정 글에는 적용하지 않는다. */
  CRAWL_MAX_AGE_DAYS: z.coerce.number().int().positive().default(365),
  DB_PATH: z.string().default('data/kau.db'),
  ANSWER_MODEL: z.string().default('openai/gpt-oss-120b'),
  FALLBACK_MODEL: z.string().default('gemini-3.5-flash-lite'),
  LAST_RESORT_MODEL: z.string().default('openai/gpt-oss-20b'),
  FACTS_MODEL: z.string().default('gemini-3.5-flash-lite'),
  /** 무료 한도는 하루 1,000개다. 질문을 임베딩할 몫을 남긴다. */
  EMBED_MAX_PER_RUN: z.coerce.number().int().positive().default(800),
  OCR_MODEL: z.string().default('gemini-3.5-flash-lite'),
  /** pyhwp가 설치된 Python 실행 파일 */
  PYTHON_BIN: z.string().default('python'),
  TZ: z.string().default('Asia/Seoul'),
});

export const env = schema.parse(process.env);

// 날짜 계산은 KST 기준이다. .env가 없어도 적용되도록 직접 지정한다.
process.env.TZ = env.TZ;
