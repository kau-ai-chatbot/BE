import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import cron from 'node-cron';
import { env } from './config/env.js';
import { reloadIndex } from './search/index.js';

// 개발 중에는 .ts, 빌드 후에는 .js를 실행한다.
const SCRIPT = fileURLToPath(new URL(`./ingest/run${import.meta.url.endsWith('.ts') ? '.ts' : '.js'}`, import.meta.url));
/** 멈춘 수집이 다음 날 수집까지 막지 않게 한다. */
const TIMEOUT_MS = 6 * 3_600_000;

interface Log {
  info(message: string): void;
  error(err: unknown, message: string): void;
}

/**
 * 수집을 별도 프로세스로 실행하고, 끝나면 검색 색인을 새로 만든다.
 * 무거운 파일 처리나 오류가 답변을 막지 않게 하려고 나눈다. 일부가 실패해도 저장된 만큼은 반영한다.
 */
export async function refresh(log: Log, { script = SCRIPT, reload = reloadIndex as () => unknown } = {}): Promise<void> {
  try {
    const code = await new Promise<number | null>((resolve, reject) => {
      const child = spawn(process.execPath, [...process.execArgv, script], { stdio: 'inherit', timeout: TIMEOUT_MS });
      child.on('error', reject);
      child.on('exit', resolve);
    });
    log.info(`정기 수집 종료 (코드 ${code})`);
  } catch (err) {
    log.error(err, '정기 수집을 실행하지 못함');
  }
  try {
    reload();
  } catch (err) {
    log.error(err, '색인 갱신 실패, 이전 색인으로 계속 답변');
  }
}

export function startSchedule(log: Log): void {
  if (!env.CRAWL_CRON) return log.info('CRAWL_CRON이 비어 있어 정기 수집을 하지 않음');
  try {
    cron.schedule(env.CRAWL_CRON, () => refresh(log), { timezone: 'Asia/Seoul', noOverlap: true });
    log.info(`정기 수집 예약: ${env.CRAWL_CRON} (KST)`);
  } catch (err) {
    log.error(err, `CRAWL_CRON 형식이 잘못됨: ${env.CRAWL_CRON}`);
  }
}
