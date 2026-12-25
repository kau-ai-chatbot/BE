import * as cheerio from 'cheerio';

export interface ListItem {
  seq: string;
  title: string;
  postedAt: string;
  /** 상단 고정 글. 번호 칸에 숫자 대신 아이콘이 있다. */
  pinned: boolean;
}

export function parseList(html: string): ListItem[] {
  const $ = cheerio.load(html);
  const items: ListItem[] = [];
  $('tr').each((_, el) => {
    const row = $(el);
    const link = row.find('td.tit a').first();
    const seq = /[?&]seq=(\d+)/.exec(link.attr('href') ?? '')?.[1];
    const postedAt = /\d{4}-\d{2}-\d{2}/.exec(row.find('li.date').text())?.[0];
    if (!seq || !postedAt) return;
    link.find('ul').remove();
    items.push({
      seq,
      title: link.text().replace(/\s+/g, ' ').trim(),
      postedAt,
      pinned: !/^\d+$/.test(row.find('td').first().text().trim()),
    });
  });
  return items;
}

export interface CollectOptions {
  fetchPage: (page: number) => Promise<ListItem[]>;
  isKnown: (seq: string) => boolean;
  /** YYYY-MM-DD. 이 날짜보다 오래된 일반 글이 나오면 멈춘다. */
  oldest: string;
  /** 저장된 일반 글이 연속으로 이만큼 나오면 멈춘다. */
  stopAfterKnown: number;
}

/**
 * 목록을 1페이지부터 내려가며 확인할 글을 모은다.
 * 고정 글은 항상 포함하고 중단 판단에서는 제외한다. 학사공지는 고정 글이 1페이지를
 * 넘기므로, 고정 글까지 세면 새 글에 닿기 전에 멈춘다.
 */
export async function collectItems(opts: CollectOptions): Promise<ListItem[]> {
  const found = new Map<string, ListItem>();
  let known = 0;
  for (let page = 1; ; page++) {
    const items = await opts.fetchPage(page);
    if (page === 1 && items.length === 0) {
      throw new Error('목록에서 글을 찾지 못했습니다. 페이지 구조가 바뀌었는지 확인이 필요합니다.');
    }
    const before = found.size;
    for (const item of items) {
      if (found.has(item.seq)) continue;
      if (!item.pinned) {
        if (item.postedAt < opts.oldest) return [...found.values()];
        known = opts.isKnown(item.seq) ? known + 1 : 0;
      }
      found.set(item.seq, item);
      if (known >= opts.stopAfterKnown) return [...found.values()];
    }
    // 마지막 페이지를 지나면 빈 목록이나 같은 목록이 나온다.
    if (found.size === before) return [...found.values()];
  }
}
