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

## 공지 수집

```
npm run crawl             # 새 글과 최근 글의 변경 사항 수집
npm run crawl -- --full   # 설정한 기간(기본 1년) 전체를 다시 확인
```

중간에 실패한 글이 있으면 `--full`로 다시 수집합니다.

API 계약과 설계는 [docs/SPEC.md](docs/SPEC.md)에 있습니다.

## 의존성

| 패키지 | 이유 |
| --- | --- |
| fastify | API 서버 |
| @fastify/cors | 허용된 프론트 도메인만 접근 |
| zod | 환경 변수와 요청 검증 |
| better-sqlite3 | 파일 하나로 운영하는 DB |
| cheerio | 공지 HTML에서 제목·본문·첨부 추출 |
| typescript, tsx, @types/* | 타입 검사와 개발 실행 |
