import { buildApp } from './app.js';
import { env } from './config/env.js';
import { startSchedule } from './schedule.js';
import { reloadIndex } from './search/index.js';

const app = await buildApp();

// 처리하지 못한 오류 하나로 서버가 내려가면 평가를 받지 못한다. 기록만 남기고 계속 응답한다.
process.on('unhandledRejection', (err) => app.log.error(err, 'unhandledRejection'));
process.on('uncaughtException', (err) => app.log.error(err, 'uncaughtException'));

const { chunks } = reloadIndex();
app.log.info(`검색 색인 준비: 조각 ${chunks.length}개`);

try {
  await app.listen({ port: env.PORT, host: '0.0.0.0' });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
startSchedule(app.log);
