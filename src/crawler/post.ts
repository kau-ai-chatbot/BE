import * as cheerio from 'cheerio';

export interface Attachment {
  filename: string;
  url: string;
}

export interface Post {
  title: string;
  writer: string | null;
  postedAt: string;
  bodyText: string;
  attachments: Attachment[];
  /** 본문에 삽입된 이미지. 공지 전체를 이미지로만 올린 글이 많다. */
  images: Attachment[];
}

export function parsePost(html: string, pageUrl: string): Post {
  const $ = cheerio.load(html);
  const header = $('.view_header').first();
  const body = $('.view_conts').first();
  const title = header.find('h4').text().replace(/\s+/g, ' ').trim();
  const postedAt = /\d{4}-\d{2}-\d{2}/.exec(header.find('li.date').text())?.[0];
  if (!title || !postedAt || body.length === 0) {
    throw new Error(`글 형식을 해석하지 못했습니다: ${pageUrl}`);
  }

  const writerItem = header.find('li.writer');
  writerItem.find('span').remove();

  const attachments = header
    .find('li.attatch a[href]')
    .map((_, el) => ({
      filename: ($(el).attr('download') || $(el).text()).trim(),
      url: new URL($(el).attr('href')!, pageUrl).href,
    }))
    .get();

  const images = body
    .find('img[src]')
    .map((_, el) => ({ filename: ($(el).attr('alt') ?? '').trim(), src: $(el).attr('src')! }))
    .get()
    .filter(({ src }) => !src.startsWith('data:'))
    .map(({ filename, src }) => ({ filename, url: new URL(src, pageUrl).href }));

  // 신청 폼 주소가 링크에만 있는 글이 많아서 href를 본문에 남긴다.
  body.find('script, style').remove();
  body.find('a[href]').each((_, el) => {
    const link = $(el);
    const href = link.attr('href')!.trim();
    if (/^https?:/i.test(href) && !link.text().includes(href)) link.append(` (${href}) `);
  });
  // HTML 소스의 줄바꿈은 공백이다. 실제 줄바꿈은 태그를 기준으로 넣는다.
  body.find('*').addBack().contents().each((_, node) => {
    if (node.type === 'text') node.data = node.data.replace(/\s+/g, ' ');
  });
  // 표의 칸 안에 있는 문단은 한 줄로 이어야 행 단위로 읽힌다.
  body.find('td br, th br').replaceWith(' ');
  body.find('td, th').find('p, div, li').append(' ');
  body.find('td, th').append(' | ');
  body.find('br').replaceWith('\n');
  body.find('p, div, li, tr, h1, h2, h3, h4, h5, h6').each((_, el) => {
    if ($(el).parents('td, th').length === 0 || el.tagName === 'tr') $(el).append('\n');
  });

  return {
    title,
    writer: writerItem.text().trim() || null,
    postedAt,
    bodyText: body
      .text()
      .replace(/[\u200b\ufeff]/g, '')
      .replace(/[^\S\n]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    attachments,
    images,
  };
}
