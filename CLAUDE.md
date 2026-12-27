# CLAUDE.md: KAU 공지 챗봇 백엔드

한국항공대 홈페이지 일반공지·학사공지 질문에 정확한 답과 출처 링크를 돌려주는 챗봇 백엔드. 2026 KAU AI Builders Challenge 예선 제출용.

이 파일은 요약이다. **구현 전에 [docs/SPEC.md](docs/SPEC.md)의 해당 절을 읽는다.** 명세를 바꾸려면 사용자에게 먼저 묻는다.
상위 폴더(Desktop)의 CLAUDE.md는 다른 프로젝트(Nerdinary 해커톤) 것이므로 이 저장소에는 적용하지 않는다.

## 우선순위

API가 절대 죽지 않음 > 출처·날짜 정확도 > 응답 속도(질문당 3초 이내) > 나머지.

핵심 내용, 날짜, 신청 방법, 출처 중 하나라도 틀리면 그 문항은 오답이고, API가 오류를 내면 평가를 받지 못한다.

## API 계약 (변경 금지, SPEC §2)

- `POST /api/chat`: `{"question"}` → `{"answer": string, "sources": string[], "gen_time": 정수 ms}`
- 잘못된 요청이나 내부 오류에도 200 + 정상 JSON. 근거가 없으면 "관련 공지를 찾지 못했습니다."와 빈 `sources`.
- `sources`는 LLM이 고른 공지 ID로 DB에서 찾은 URL만 쓴다.
- `POST /api/chat/web`: 프론트 화면용. 카드(`tickets`) 또는 문장(`text`)으로 답한다. 형식은 SPEC §2.
- `GET /health`: `{"ok": true, "notices": n}`

## 스택 (SPEC §3)

Node.js 22, TypeScript ESM, Fastify, zod, SQLite(better-sqlite3), cheerio. 임베딩은 Gemini, 답변은 Groq(실패 시 Gemini 1회). Python은 hwp 변환에만 쓴다.

## 절대 규칙 (SPEC §10)

- 특정 질문의 답을 코드·DB·프롬프트에 미리 넣지 않는다. `eval/`은 채점용으로만 읽는다.
- API 키를 코드, 로그, 커밋에 남기지 않는다.
- 학교 서버에 병렬 요청 금지. 요청 간격은 `CRAWL_DELAY_MS` 이상.
- 글 식별은 항상 `seq`. 게시판 추가는 `src/config/boards.ts`에 항목 하나로 끝나야 한다.
- 의존성을 추가하면 README에 이유를 한 줄 적는다.

## Git

- `main`에 직접 커밋한다. 이슈와 PR은 만들지 않는다.
- 커밋 하나에는 한 가지 작업만 담고, 커밋마다 `npm run typecheck`가 통과해야 한다.
- 형식은 `타입: 한국어 요약`. 요약은 50자 이내로 쓰고 마침표를 붙이지 않는다. 예: `feat: 일반공지 목록 크롤러 추가`
- 타입: `feat` 기능, `fix` 버그 수정, `refactor` 동작 변화 없는 정리, `test` 테스트·eval, `docs` 문서, `chore` 설정·의존성·배포.
- 이유가 제목만으로 드러나지 않으면 본문에 한두 줄 적는다.
- 커밋에 `Co-Authored-By` 등 AI 표시를 넣지 않는다.
- `git push`는 사용자 확인 후 한다.

## 명령어

```
npm run dev         # 개발 서버
npm run typecheck   # 타입 검사
npm test            # 단위 테스트
npm run crawl       # 증분 수집 (전체 재확인은 -- --full)
npm run search -- "질문"   # 검색 결과 확인
npm run build && npm start
```

`npm run eval`은 해당 단계에서 추가한다.

## 진행 상황 (SPEC §11, 목표 12/31)

- [x] 1. 수집: 목록·글 크롤러, 증분 수집
- [x] 2. 첨부 텍스트 추출, 이미지 공지 OCR
- [ ] 3. 조각 + 임베딩 + 메모리 검색: 코드 완료, 임베딩은 무료 한도(하루 1,000개)로 나눠 진행 중(`npm run crawl -- --attachments`로 이어짐)
- [ ] 4. `/api/chat`: 동작 확인. 남은 문제: 무료 한도(Groq 분당 8,000토큰)라 1분에 질문 1~2개를 넘으면 답을 못 만들 수 있음
- [ ] 5. Docker 배포 (12/28 목표): 이미지와 HTTPS 구성은 로컬에서 확인, 서버(GCP e2-micro) 준비 대기
- [x] 6. `facts` + 날짜 필터
- [ ] 7. 크론 완료. eval, README 남음

각 단계가 끝나면 실행해서 확인한 결과를 보고하고 다음으로 넘어간다.
