# 상세 명세: KAU 공지 챗봇 백엔드

이 저장소는 한국항공대(KAU) 홈페이지 **일반공지·학사공지**에 대해 질문하면 정확한 답과 출처 링크를 돌려주는 챗봇의 백엔드다. 2026 KAU AI Builders Challenge 예선 제출용이다. 아래 내용이 이 프로젝트의 기준이며, 바꾸려면 사용자에게 먼저 묻는다.

## 1. 목표와 채점 방식 (코드 판단의 기준)

심사위원이 우리 API에 공통 질문 5~10개를 보내 채점한다.

- **정확도 30점:** 핵심 내용, 날짜, 신청 방법, 출처 링크 중 하나라도 틀리거나 빠지면 그 문항 전체가 오답이다.
- **속도 20점:** 질문 전송부터 API 응답 전체를 받을 때까지 잰다. 정답인 문항만 시간 평가한다.
- **API가 오류를 내면 평가 자체를 받지 못한다.** 어떤 경우에도 500을 내지 말고 정상 JSON으로 응답한다.
- 본선(1/31)에서는 수집 범위가 교내뉴스·학생역량관리시스템·대학일자리플러스센터·산학협력단으로 넓어지고, 수집·갱신 자동화와 확장성도 채점한다. 게시판 추가가 설정 한 줄로 끝나는 구조로 만든다.

우선순위: **API가 절대 죽지 않음 > 출처·날짜 정확도 > 응답 속도(질문당 3초 이내) > 나머지.**

## 2. API 계약 (변경 금지)

```
POST /api/chat
Content-Type: application/json

요청:  {"question": "일반공지에서 현재 신청 가능한 교내 공모전 알려줘"}
응답:  {
  "answer": "12월 18일 기준, 2026 KAU AI Builders Challenge에 신청할 수 있습니다. 12월 18일 23:59까지 구글폼으로 지원서를 제출하세요.",
  "sources": ["https://www.kau.ac.kr/kaulife/notice.php?code=s1101&page=&mode=read&seq=11579"],
  "gen_time": 1250
}
```

- `answer`: 한국어 문자열. 핵심 내용, 날짜(시각 포함), 신청 방법을 빠짐없이 짧게 담는다.
- `sources`: 근거 공지의 URL 배열. **LLM이 만든 문자열을 쓰지 않는다.** LLM이 고른 공지 ID로 DB에 저장된 URL을 찾아 넣는다.
- `gen_time`: 서버가 요청을 받은 시점부터 응답 직전까지 걸린 시간(ms, 정수).
- 근거를 못 찾으면 `{"answer": "관련 공지를 찾지 못했습니다.", "sources": [], "gen_time": n}`으로 응답한다. 지어내지 않는다.
- 잘못된 요청(빈 질문, JSON 아님)도 400이 아니라 200 + 안내 문구로 응답한다.
- `GET /health`는 `{"ok": true, "notices": <DB 공지 수>}`를 돌려준다.
- CORS는 `ALLOWED_ORIGINS`에 있는 프론트 도메인만 허용한다.

### 웹 화면용 `POST /api/chat/web`

프론트 화면에서만 쓴다. 심사용 `/api/chat`과 요청은 같고 응답만 다르다. LLM은 똑같이 1회 호출한다.

신청·모집 공지를 묻는 질문은 카드로 답한다.

```
{
  "type": "tickets",
  "message": "1건을 찾았어요.",
  "tickets": [{
    "id": "11624",
    "title": "[미래교육혁신원 교수학습센터] 2027년 1월 영어 스피치(스피킹/발음) 클리닉 참여자 모집",
    "status": "open",
    "start_date": null,
    "deadline": "2026-12-30",
    "deadline_time": null,
    "deadline_label": "마감",
    "target": "학부 재학생 및 휴학생",
    "method": "학생역량관리시스템 로그인 후 신청",
    "url": "https://www.kau.ac.kr/kaulife/notice.php?code=s1101&page=&mode=read&seq=11624"
  }]
}
```

그 밖의 질문, 공지를 못 찾은 경우, 잘못된 요청과 오류는 문장으로 답한다. HTTP 상태는 항상 200이다.

```
{"type": "text", "message": "관련 공지를 찾지 못했습니다.", "tickets": [], "sources": []}
```

- `id`: 공지의 `seq`. `title`: 공지 원래 제목.
- `status`: `open`(접수 중), `upcoming`(시작 전), `closed`(마감), `null`(기간 정보 없음). 코드가 날짜로 계산한다.
- `start_date`, `deadline`: `YYYY-MM-DD`. `deadline_time`: `HH:MM`. `target`, `method`: 문장. 공지에 없으면 모두 `null`.
- `deadline_label`: 항상 "마감".
- 카드 값은 LLM이 고른 공지 ID로 DB에서 찾아 채운다. LLM이 쓴 문자열은 문장 답변의 `message`에만 쓴다.

## 3. 기술 스택

| 영역 | 선택 |
| --- | --- |
| 런타임 | Node.js 22 LTS, TypeScript (ESM), `tsx`로 개발 실행 |
| API 서버 | Fastify, `@fastify/cors`, 요청 검증은 zod |
| 크롤링 | 내장 `fetch` + cheerio |
| PDF | `unpdf` |
| HWPX | jszip으로 압축 해제 후 `Contents/section*.xml`에서 텍스트 추출 |
| 이미지 공지 | 본문이 80자 미만이면 본문 이미지를 sharp로 PNG 변환 후 Gemini `gemini-3.5-flash-lite`로 글자 읽기(OCR). 쪽당 평균 100자 미만인 PDF도 같은 모델로 읽음 |
| HWP (구형) | `scripts/hwp2txt.py`가 pyhwp로 텍스트 추출(`hwp5txt`는 표 내용을 버려서 쓰지 않음). Node는 `child_process`로 실행하고 결과 텍스트만 받음 |
| DB | SQLite (`better-sqlite3`), 파일은 `data/kau.db` |
| 임베딩 | Gemini `gemini-embedding-001` (`@google/genai`) |
| 답변 LLM | Groq `openai/gpt-oss-120b` (`groq-sdk`), 실패·타임아웃 시 Gemini Flash-Lite 계열, 그다음 Groq `openai/gpt-oss-20b`로 재시도(한도가 모델마다 따로 계산됨) |
| 검색 | 서버 시작 시 임베딩을 메모리(Float32Array)에 올려 코사인 유사도 계산. 글자 2개 단위 키워드 검색(BM25)과 순위를 합침(RRF). 임베딩 한도에 걸리거나 Gemini가 멈춰도 키워드 검색으로 답함 |
| 스케줄 | `node-cron`, 매일 06:00 KST 증분 수집 |
| 배포 | Docker (Node + Python + pyhwp 설치), 항상 켜진 VM, Caddy로 HTTPS |

Python은 hwp 변환에만 쓴다. 다른 기능을 Python으로 만들지 않는다.

## 4. 수집 대상

`src/config/boards.ts`에 게시판을 배열로 정의한다. 게시판 추가는 이 배열에 항목 하나를 넣는 것으로 끝나야 한다.

| 게시판 | 목록 URL | 글 URL 형식 |
| --- | --- | --- |
| 일반공지 | `https://www.kau.ac.kr/kaulife/notice.php?code=s1101&page={N}` | `https://www.kau.ac.kr/kaulife/notice.php?code=s1101&page=&mode=read&seq={seq}` |
| 학사공지 | `https://www.kau.ac.kr/kaulife/acdnoti.php?code=s1201&page={N}` | `https://www.kau.ac.kr/kaulife/acdnoti.php?code=s1201&page=&mode=read&seq={seq}` |

일반공지 페이지 구조 (확인됨):
- 목록은 한 페이지에 20개. 칸은 번호, 제목, 작성자(부서), 등록일(YYYY-MM-DD), 조회수, 첨부 아이콘.
- 표시되는 번호와 `seq`는 다르다. **글 식별은 항상 `seq`로 한다.**
- 페이지 파라미터는 `page=N`.
- 학사공지에는 상단 고정 공지(확성기 아이콘, 오래된 날짜)가 있다. 고정 글도 수집하되 중복 저장하지 않는다.

학사공지 페이지 구조 (2026-12-25 확인):
- 고정 글은 번호 칸에 숫자가 없다. 1페이지 20개 전부와 2페이지 앞 13개가 고정 글이고, 일반 글은 그 뒤부터 시작한다.
- 따라서 아래 증분 수집의 "연속으로 나오면 멈춘다"는 판단에서 고정 글은 세지 않는다. 세면 1페이지에서 멈춰 새 글을 놓친다.
- 목록 순서는 `seq` 순서와 다르다. `seq` 크기로 새 글을 판단하지 않는다.

크롤링 규칙:
- 요청 사이에 `CRAWL_DELAY_MS`(기본 1500ms) 이상 대기. 동시 요청 금지.
- User-Agent에 팀 프로젝트임을 밝힌다.
- 최초 수집은 최근 1년치(또는 설정한 페이지 수)까지만 한다.
- 증분 수집: 목록 1페이지부터 내려가며 이미 DB에 있는 `seq`가 연속으로 나오면 멈춘다. 본문 해시가 바뀐 글은 다시 처리한다.
- 실패한 글은 로그를 남기고 건너뛴다. 크롤러 오류가 API 서버를 죽이면 안 된다.

## 5. 데이터 모델 (`src/db/schema.sql`)

```sql
CREATE TABLE notices (
  id INTEGER PRIMARY KEY,
  board TEXT NOT NULL,            -- 'general' | 'academic' | 이후 추가
  seq TEXT NOT NULL,
  title TEXT NOT NULL,
  writer TEXT,
  posted_at TEXT NOT NULL,        -- YYYY-MM-DD
  url TEXT NOT NULL,
  body_text TEXT,
  content_hash TEXT,
  crawled_at TEXT NOT NULL,
  UNIQUE(board, seq)
);

CREATE TABLE attachments (
  id INTEGER PRIMARY KEY,
  notice_id INTEGER NOT NULL REFERENCES notices(id),
  filename TEXT,
  url TEXT,
  text TEXT,                       -- 추출 실패 시 NULL
  kind TEXT NOT NULL DEFAULT 'file',      -- 'file' 첨부파일 | 'image' 본문 이미지
  status TEXT NOT NULL DEFAULT 'pending'  -- 'pending' | 'done' | 'failed' | 'skipped'
);

-- 수집 시 LLM으로 공지 원문에서 뽑아 둔 구조화 정보
CREATE TABLE facts (
  notice_id INTEGER PRIMARY KEY REFERENCES notices(id),
  apply_start TEXT,                -- ISO 8601, KST
  apply_end TEXT,                  -- ISO 8601, KST (예: 2026-12-18T23:59)
  method TEXT,                     -- 신청 방법 한 줄
  target TEXT,                     -- 대상
  summary TEXT                     -- 2~3문장 요약
);

CREATE TABLE chunks (
  id INTEGER PRIMARY KEY,
  notice_id INTEGER NOT NULL REFERENCES notices(id),
  text TEXT NOT NULL,              -- 앞에 "[게시판] 제목 (등록일)"을 붙여 저장
  ord INTEGER NOT NULL,            -- 공지 안에서의 순서. 본문이 먼저, 첨부가 뒤
  embedding BLOB                   -- Float32 벡터. 아직 임베딩하지 않았으면 NULL
);
```

`facts`는 공지 원문을 정리한 것이다. 정답 세트의 답을 넣는 곳이 아니다.

## 6. 처리 흐름

**수집 (크론 또는 `npm run crawl`)**
1. 목록 → 새 `seq` 찾기 → 글 페이지에서 제목, 작성자, 등록일, 본문, 첨부 링크 저장.
2. 첨부 다운로드 → 확장자별 텍스트 추출(pdf, hwpx, hwp). 본문이 80자 미만인 글은 본문 이미지도 OCR로 읽는다. 첨부 이미지와 기타 형식은 건너뜀.
3. 본문 + 첨부 텍스트로 LLM 1회 호출 → `facts` 저장 (JSON 출력, 없는 값은 null).
4. 본문 + 첨부를 500~800자 조각으로 나눠 임베딩 → `chunks` 저장.
5. 끝나면 메모리 검색 인덱스를 다시 읽는다(서버 재시작 없이).

**질문 (`POST /api/chat`)**
1. 오늘 날짜(KST)를 구한다. 질문에 "현재/지금/신청 가능/이번 주" 같은 표현이 있으면 `apply_end >= 지금`인 공지만 남기는 필터를 켠다.
2. 질문 임베딩 → 코사인 유사도 상위 조각 → 공지 단위로 묶어 상위 5개 공지.
3. 각 공지의 제목, 등록일, `facts`, 관련 조각을 ID와 함께 프롬프트에 넣고 LLM **1회** 호출.
4. LLM 출력은 JSON `{"answer": string, "used_ids": number[]}`. `used_ids`로 DB에서 URL을 찾아 `sources`를 만든다. 존재하지 않는 ID는 버린다.
5. 전체에 타임아웃(기본 8초). Groq 실패나 타임아웃 시 Gemini로 한 번 재시도, 그래도 실패하면 정상 JSON 안내 문구.

**답변 프롬프트 원칙**
- 제공된 공지에 있는 내용만 쓴다. 없으면 "관련 공지를 찾지 못했습니다"라고 쓴다.
- 날짜에 따라 달라지는 답은 "M월 D일 기준"으로 시작한다.
- 마감 시각, 신청 방법(구글폼, 이메일, 방문 등)을 빠뜨리지 않는다.
- 3문장 안팎으로 짧게. 인사말·부연 금지.
- 온도 0, reasoning effort는 low.

## 7. 디렉터리 구조

```
src/
  server.ts            Fastify 앱, /api/chat, /health
  config/              env 로딩, boards.ts
  crawler/             list.ts, post.ts, attachments.ts
  parse/               pdf.ts, hangul.ts(hwp·hwpx 구분), hwpx.ts, hwp.ts, ocr.ts
  db/                  schema.sql, db.ts
  ingest/              facts.ts, chunk.ts, embed.ts, run.ts
  search/              index.ts (메모리 인덱스), retrieve.ts
  answer/              prompt.ts, generate.ts
  jobs/                schedule.ts
scripts/
  hwp2txt.py           hwp5txt 래퍼, 표준출력으로 텍스트
  eval.ts              정답 세트 CSV로 API 채점
data/                  kau.db, 다운로드한 첨부 (git 제외)
Dockerfile
.env.example
README.md
```

## 8. 명령어

```
npm run dev      # tsx watch로 서버 실행
npm run crawl    # 수집 1회 실행
npm run eval     # scripts/eval.ts: eval/questions.csv로 API 호출 후 답변·출처·응답시간 기록
npm run build && npm start
```

## 9. 환경 변수 (`.env`, 커밋 금지)

```
PORT=8000
GROQ_API_KEY=
GEMINI_API_KEY=
ALLOWED_ORIGINS=http://localhost:5173
CRAWL_DELAY_MS=1500
TZ=Asia/Seoul
```

`.env.example`에는 키 이름만 둔다.

## 10. 절대 규칙

- **특정 질문에 대한 답을 코드·DB·프롬프트에 미리 넣지 않는다.** 정답 세트(eval/)는 채점용으로만 읽는다. 어기면 심사 제외나 수상 취소다.
- API 키와 비밀번호를 코드, 로그, 커밋에 남기지 않는다.
- `/api/chat` 계약(필드명, 타입)을 바꾸지 않는다.
- 학교 서버에 부하를 주는 병렬 크롤링을 하지 않는다.
- 새 의존성을 추가하면 README에 이유를 한 줄 적는다.

## 11. 작업 순서 (1주 목표: 12/31까지)

1. 프로젝트 초기화, DB 스키마, 일반공지 목록·글 수집 → DB 저장 확인. 학사공지 URL 형식 확인 후 추가.
2. 첨부 텍스트 추출 (pdf, hwpx, hwp).
3. 조각 나누기 + 임베딩 + 메모리 검색.
4. 답변 생성 + `/api/chat` + `/health`. 계약대로 응답하는지 curl로 확인.
5. Docker로 VM 배포, HTTPS, 임시 API 주소를 팀에 공유 (12/28 목표).
6. `facts` 추출과 "현재 신청 가능" 날짜 필터.
7. 크론 증분 수집, `scripts/eval.ts`, README.

각 단계가 끝나면 실행해서 확인한 결과를 짧게 보고하고 다음 단계로 넘어간다.

## 12. 아직 정해지지 않은 것

- 첨부 hwp/pdf에만 있는 내용도 채점 범위인지 운영진 답변 대기. 그전까지는 포함된다고 보고 처리한다.
- 학생역량관리시스템처럼 로그인이 필요한 페이지는 예선 범위가 아니다. 다루지 않는다.
