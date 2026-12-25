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

API 계약과 설계는 [docs/SPEC.md](docs/SPEC.md)에 있습니다.

## 의존성

| 패키지 | 이유 |
| --- | --- |
| fastify | API 서버 |
| @fastify/cors | 허용된 프론트 도메인만 접근 |
| zod | 환경 변수와 요청 검증 |
| better-sqlite3 | 파일 하나로 운영하는 DB |
| typescript, tsx, @types/* | 타입 검사와 개발 실행 |
