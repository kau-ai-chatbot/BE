# KAU 공지 챗봇 백엔드

한국항공대 일반공지·학사공지에 대한 질문에 답과 출처 링크를 돌려주는 API 서버입니다. 2026 KAU AI Builders Challenge 예선 제출용이며, 현재 초기 설정 단계입니다.

## 실행

Node.js 22 이상이 필요합니다.

```
npm install
cp .env.example .env   # API 키 입력
npm run dev
curl http://localhost:8000/health
```

HWP 첨부를 추출하려면 Python과 pyhwp가 필요합니다. 설치한 뒤 `.env`의 `PYTHON_BIN`에 경로를 적습니다.

```
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt   # macOS·Linux는 .venv/bin/python
```

## 공지 수집

```
npm run crawl             # 새 글과 최근 글의 변경 사항 수집
npm run crawl -- --full   # 설정한 기간(기본 1년) 전체를 다시 확인
npm run crawl -- --attachments   # 대기 중인 첨부와 이미지만 처리
```

임베딩은 한 번에 800개까지 처리하고 남은 것은 다음 실행 때 이어서 합니다. Gemini 무료 한도(하루 1,000개)를 질문 검색과 나눠 쓰기 때문이며, `EMBED_MAX_PER_RUN`으로 바꿀 수 있습니다.

서버를 켜 두면 매일 06:00(KST)에 자동으로 수집하고 검색에 반영합니다. 시각은 `CRAWL_CRON`으로 바꾸고, 비우면 수집하지 않습니다. 개발 PC와 서버가 같은 Gemini 키를 쓰면 하루 한도를 나눠 쓰므로 한쪽은 비워 둡니다.

중간에 실패한 글이 있으면 `--full`로 다시 수집합니다.

## 배포

Docker가 설치된 서버에서 실행합니다. Caddy가 HTTPS 인증서를 자동으로 발급하며, 80과 443 포트가 열려 있어야 합니다.

```
cp .env.example .env      # API 키와 ALLOWED_ORIGINS 입력, DOMAIN=서버 도메인 추가
sudo chown -R 1000:1000 data   # 컨테이너가 node 사용자(1000)로 실행된다
docker compose up -d --build
docker compose exec api node dist/ingest/run.js   # 공지 수집
```

도메인이 없으면 `DOMAIN=1-2-3-4.sslip.io`처럼 서버 IP로 만든 주소를 쓸 수 있습니다. 수집해 둔 `data/kau.db`를 서버의 `data/`에 옮기면 처음부터 수집하지 않아도 됩니다. 복사하기 전에 수집을 끝내야 합니다.

API 계약과 설계는 [docs/SPEC.md](docs/SPEC.md)에 있습니다.

## 의존성

| 패키지 | 이유 |
| --- | --- |
| fastify | API 서버 |
| @fastify/cors | 허용된 프론트 도메인만 접근 |
| zod | 환경 변수와 요청 검증 |
| node-cron | 매일 06:00 공지 자동 수집 |
| better-sqlite3 | 파일 하나로 운영하는 DB |
| cheerio | 공지 HTML에서 제목·본문·첨부 추출 |
| unpdf | PDF 첨부에서 텍스트 추출 |
| jszip | HWPX 압축 해제 |
| sharp | 이미지 공지(GIF 등)를 OCR용 PNG로 변환 |
| groq-sdk | 답변 생성 |
| @google/genai | 이미지 공지의 글자 읽기(OCR), 임베딩, 예비 답변 생성 |
| pyhwp, six (Python) | 구형 HWP 텍스트 추출. six는 pyhwp가 쓰지만 의존성에 빠져 있어 직접 설치 |
| typescript, tsx, @types/* | 타입 검사와 개발 실행 |
