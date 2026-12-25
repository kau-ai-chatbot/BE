CREATE TABLE IF NOT EXISTS notices (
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

CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY,
  notice_id INTEGER NOT NULL REFERENCES notices(id),
  filename TEXT,
  url TEXT,
  text TEXT,                       -- 추출 실패 시 NULL
  kind TEXT NOT NULL DEFAULT 'file',      -- 'file' 첨부파일 | 'image' 본문 이미지
  status TEXT NOT NULL DEFAULT 'pending'  -- 'pending' | 'done' | 'failed' | 'skipped'
);

-- 수집 시 LLM으로 공지 원문에서 뽑아 둔 구조화 정보
CREATE TABLE IF NOT EXISTS facts (
  notice_id INTEGER PRIMARY KEY REFERENCES notices(id),
  apply_start TEXT,                -- ISO 8601, KST
  apply_end TEXT,                  -- ISO 8601, KST (예: 2026-12-18T23:59)
  method TEXT,                     -- 신청 방법 한 줄
  target TEXT,                     -- 대상
  summary TEXT                     -- 2~3문장 요약
);

CREATE TABLE IF NOT EXISTS chunks (
  id INTEGER PRIMARY KEY,
  notice_id INTEGER NOT NULL REFERENCES notices(id),
  text TEXT NOT NULL,              -- 앞에 "[게시판] 제목 (등록일)"을 붙여 저장
  ord INTEGER NOT NULL,            -- 공지 안에서의 순서. 본문이 먼저, 첨부가 뒤
  embedding BLOB                   -- Float32 벡터. 아직 임베딩하지 않았으면 NULL
);
