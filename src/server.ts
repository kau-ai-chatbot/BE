import cors from '@fastify/cors';
import Fastify from 'fastify';
import { env } from './config/env.js';
import { countNotices } from './db/db.js';

const app = Fastify({ logger: true });

await app.register(cors, { origin: env.ALLOWED_ORIGINS });

app.get('/health', async () => ({ ok: true, notices: countNotices() }));

await app.listen({ port: env.PORT, host: '0.0.0.0' });
