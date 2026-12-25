export interface Board {
  /** notices.board에 저장하는 값 */
  id: string;
  name: string;
  listUrl: (page: number) => string;
  postUrl: (seq: string) => string;
}

function kauBoard(id: string, name: string, path: string, code: string): Board {
  const base = `https://www.kau.ac.kr/kaulife/${path}?code=${code}`;
  return {
    id,
    name,
    listUrl: (page) => `${base}&page=${page}`,
    postUrl: (seq) => `${base}&page=&mode=read&seq=${seq}`,
  };
}

/** 게시판을 추가할 때는 이 배열에 항목 하나만 넣는다. */
export const boards: Board[] = [
  kauBoard('general', '일반공지', 'notice.php', 's1101'),
  kauBoard('academic', '학사공지', 'acdnoti.php', 's1201'),
];
