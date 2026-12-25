import { readFile } from 'node:fs/promises';
import * as cheerio from 'cheerio';
import JSZip from 'jszip';

export async function parseHwpx(path: string): Promise<string> {
  const zip = await JSZip.loadAsync(await readFile(path));
  const sections = Object.keys(zip.files)
    .filter((name) => /^Contents\/section\d+\.xml$/.test(name))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const texts: string[] = [];
  for (const name of sections) texts.push(sectionText(await zip.file(name)!.async('string')));
  return texts.join('\n');
}

function sectionText(xml: string): string {
  const $ = cheerio.load(xml, { xml: true });
  let out = '';
  // hp:t만 글자다. 표는 칸을 " | "로, 행을 줄바꿈으로 나눈다.
  const walk = (node: ReturnType<typeof $.root>[0]['children'][number], inCell: boolean) => {
    if (node.type !== 'tag') return;
    const name = node.name.replace(/^.*:/, '');
    if (name === 't') {
      for (const c of node.children) {
        if (c.type === 'text') out += c.data;
        else if (c.type === 'tag') out += /lineBreak$/.test(c.name) && !inCell ? '\n' : ' ';
      }
      return;
    }
    for (const c of node.children) walk(c, inCell || name === 'tc');
    if (name === 'tc') out += ' | ';
    else if (name === 'tr') out += '\n';
    else if (name === 'p') out += inCell ? ' ' : '\n';
  };
  for (const node of $.root()[0]!.children) walk(node, false);
  return out;
}
