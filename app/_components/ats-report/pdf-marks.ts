import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import { locate, type Passage, type Part } from '@/lib/resume-locations';

type PageText = Awaited<ReturnType<PDFPageProxy['getTextContent']>>;
export type PageCache = Map<number, Promise<{ page: PDFPageProxy; items: TextItem[]; styles: PageText['styles'] }>>;
export type PdfMark = { page: number; boxes: {left:number; top:number; width:number; height:number; angle:number}[] };

function pageText(pdf: PDFDocumentProxy, cache: PageCache, number: number) {
  if (!cache.has(number)) cache.set(number, pdf.getPage(number).then(async page => {
    const {items, styles} = await page.getTextContent();
    return {page, styles, items: items.filter((item): item is TextItem => 'str' in item)};
  }));
  return cache.get(number)!;
}

// Project the PDF baseline into the same rotated, cropped viewport as the canvas.
// Relative coordinates stay registered when the preview resizes or zooms.
function project(part: Part, {page, items, styles}: Awaited<ReturnType<typeof pageText>>, ctx: CanvasRenderingContext2D) {
  const item = items[part.run];
  const font = styles[item.fontName];
  const view = page.getViewport({scale:1});
  const [a,b,c,d,x,y] = item.transform;
  const [px,py] = view.convertToViewportPoint(x,y);
  const [dx,dy] = view.convertToViewportPoint(x+a,y+b);
  const angle = Math.atan2(dy-py,dx-px);
  const height = Math.hypot(c,d) * view.userUnit;
  const ascent = height * (font?.ascent || .82);
  const width = item.width * view.userUnit;
  ctx.font = '100px ' + (font?.fontFamily || 'sans-serif');
  const measured = ctx.measureText(item.str).width;
  const prefix = (end: number) => measured ? width * ctx.measureText(item.str.slice(0,end)).width / measured : 0;
  const start = prefix(part.start);
  const end = prefix(part.end);
  const along = item.dir === 'rtl' ? width-end : start;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return {
    left: 100 * (px + along*cos + ascent*sin) / view.width,
    top: 100 * (py + along*sin - ascent*cos) / view.height,
    width: 100 * (end-start) / view.width,
    height: 100 * (ascent + .23*height) / view.height,
    angle,
  };
}

export async function findMarks(pdf: PDFDocumentProxy, cache: PageCache, passage: Passage, cancelled: () => boolean) {
  const ctx = document.createElement('canvas').getContext('2d')!;
  const marks: PdfMark[] = [];
  for (let page = 1; page <= pdf.numPages && !cancelled(); page++) {
    const data = await pageText(pdf, cache, page);
    if (cancelled()) return [];
    for (const parts of locate(data.items.map(item => item.str), passage)) {
      const boxes = parts.map(p => project(p, data, ctx)).filter(b => b.width > 0 && b.height > 0);
      if (boxes.length) marks.push({page,boxes});
    }
  }
  return marks;
}
