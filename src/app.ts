import cors from '@fastify/cors';
import Fastify, { type FastifyRequest } from 'fastify';
import { z } from 'zod';
import { answerForWeb, answerQuestion, UNAVAILABLE, type Answer } from './answer/answer.js';
import type { WebAnswer } from './answer/web.js';
import { env } from './config/env.js';
import { countNotices } from './db/db.js';

const INVALID = '질문을 question 필드에 문자열로 담아 보내 주세요.';
const MAX_QUESTION = 1_000;
const bodySchema = z.object({ question: z.string().trim().min(1) });

declare module 'fastify' {
  interface FastifyRequest {
    receivedAt: number;
  }
}

export async function buildApp({ answer = answerQuestion, webAnswer = answerForWeb, logger = true } = {}) {
  const app = Fastify({ logger });
  await app.register(cors, { origin: env.ALLOWED_ORIGINS });

  app.decorateRequest('receivedAt', 0);
  app.addHook('onRequest', async (req) => {
    req.receivedAt = performance.now();
  });
  const reply = (req: FastifyRequest, result: Answer) => ({
    answer: result.answer,
    sources: result.sources,
    gen_time: Math.round(performance.now() - req.receivedAt),
  });

  app.get('/health', async () => ({ ok: true, notices: countNotices() }));

  app.post('/api/chat', {
    // JSON이 아닌 요청 등 핸들러에 닿기 전의 오류도 200과 정상 JSON으로 답한다.
    errorHandler: (err, req, res) => {
      req.log.warn(err);
      return res.code(200).send(reply(req, { answer: INVALID, sources: [] }));
    },
  }, async (req) => {
    const body = bodySchema.safeParse(req.body);
    if (!body.success) return reply(req, { answer: INVALID, sources: [] });
    try {
      return reply(req, await answer(body.data.question.slice(0, MAX_QUESTION)));
    } catch (err) {
      req.log.error(err);
      return reply(req, { answer: UNAVAILABLE, sources: [] });
    }
  });

  const webText = (message: string): WebAnswer => ({ type: 'text', message, tickets: [], sources: [] });
  app.post('/api/chat/web', {
    errorHandler: (err, req, res) => {
      req.log.warn(err);
      return res.code(200).send(webText(INVALID));
    },
  }, async (req) => {
    const body = bodySchema.safeParse(req.body);
    if (!body.success) return webText(INVALID);
    try {
      return await webAnswer(body.data.question.slice(0, MAX_QUESTION));
    } catch (err) {
      req.log.error(err);
      return webText(UNAVAILABLE);
    }
  });

  return app;
}
