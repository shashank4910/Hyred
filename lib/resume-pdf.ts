/** Server-side PDF.js layout hints. All positions are in PDF page coordinates. */
interface TextItem {
  str: string;
  width: number;
  transform: number[];
}

interface Operators {
  fnArray: ArrayLike<number>;
  argsArray: unknown[];
}

export interface ResumePdfPage {
  pageNumber: number;
  getTextContent(): Promise<{ items: TextItem[] }>;
  getOperatorList(): Promise<Operators>;
}

interface Point { x: number; y: number }
interface Line extends Point { text: string; size: number }
interface Mark extends Point { width: number; drawn: boolean }

// pdf-parse-fork's bundled PDF.js 1.10.100. Avoid importing another worker
// bundle. Only use these path encodings with this version.
const SAVE = 10, RESTORE = 11, TRANSFORM = 12, MOVE = 13, LINE = 14, CURVE = 15,
  CLOSE = 18, RECT = 19, STROKE = 20, FILL = 22, LAST_FILL = 27,
  SHOW_TEXT = 44, FORM_BEGIN = 74, FORM_END = 75, PATH = 91;

function compose([a,b,c,d,e,f]: number[], [g,h,i,j,k,l]: number[]) {
  return [a*g+c*h, b*g+d*h, a*i+c*j, b*i+d*j, a*k+c*l+e, b*k+d*l+f];
}

// A filled circle or short rectangular dash. Ignore clipping paths, strokes,
// multi-part shapes (icons, outlined text) and full-width separator rules.
function drawnMark([ops, coords]: [number[], number[]], matrix: number[]): Mark | undefined {
  if (ops.length > 18 || coords.length > 98) return;
  const rect = ops.length === 1 && ops[0] === RECT;
  const end = ops.length - Number(ops.at(-1) === CLOSE);
  const box = rect || (end >= 4 && end <= 5 && ops[0] === MOVE &&
    ops.slice(1, end).every(op => op === LINE));
  if (!box && !(ops[0] === MOVE && end >= 5 && ops.slice(1, end).every(op => op === CURVE))) return;

  const [a,b,c,d,e,f] = matrix;
  if (b || c) return;
  let [left, bottom] = coords;
  let right = left, top = bottom;
  if (rect) {
    right += coords[2];
    top += coords[3];
  } else {
    for (let i = 2; i < coords.length; i += 2) {
      left = Math.min(left, coords[i]);
      right = Math.max(right, coords[i]);
      bottom = Math.min(bottom, coords[i+1]);
      top = Math.max(top, coords[i+1]);
    }
  }
  const width = Math.abs(a*(right-left)), height = Math.abs(d*(top-bottom));
  if (!(width >= 1.5 && width <= 6 && height >= 0.5)) return;
  const ratio = height / width;
  if (!(ratio >= 0.86 && ratio <= 1.14) && !(box && ratio >= 0.13 && ratio <= 0.38)) return;
  return { x: a*(left+right)/2+e, y: d*(bottom+top)/2+f, width, drawn: true };
}

function drawingMarks({fnArray, argsArray}: Operators): Mark[] {
  const marks: Mark[] = [];
  const stack: number[][] = [];
  let matrix = [1,0,0,1,0,0];
  for (let i = 0; i < fnArray.length; i++) {
    const op = fnArray[i];
    if (op === SAVE || op === FORM_BEGIN) {
      stack.push(matrix);
      if (stack.length > 128) return [];
      if (op === FORM_BEGIN) {
        const form = (argsArray[i] as [number[] | null])[0];
        if (form) matrix = compose(matrix, form);
      }
    } else if (op === RESTORE || op === FORM_END) {
      const previous = stack.pop();
      if (!previous) return [];
      matrix = previous;
    } else if (op === TRANSFORM) {
      matrix = compose(matrix, argsArray[i] as number[]);
    } else if (op === PATH && fnArray[i+1] >= FILL && fnArray[i+1] <= FILL + 1) {
      const mark = drawnMark(argsArray[i] as [number[], number[]], matrix);
      if (mark) marks.push(mark);
      if (marks.length > 512) return [];
    }
  }
  return marks;
}

// PDF.js can interpret small glyph positioning adjustments as word breaks.
// Reuse only the literal characters from a single matching showText run,
// preserving actual spaces and rejecting ambiguous runs or large gaps.
function literalRuns({fnArray, argsArray}: Operators) {
  const runs = new Map<string, string | null>();
  for (let i = 0; i < fnArray.length; i++) {
    if (fnArray[i] !== SHOW_TEXT) continue;
    const [glyphs] = argsArray[i] as [(number | {unicode: string})[]];
    if (glyphs.some(g => typeof g === 'number' && Math.abs(g) > 120)) continue;
    const text = glyphs.map(g => typeof g === 'number' ? '' : g.unicode).join('');
    const key = text.replace(/\s/g, '');
    if (key.length < 3) continue;
    runs.set(key, runs.has(key) && runs.get(key) !== text ? null : text);
  }
  return runs;
}

// Blank is a positive observation. Unknown commands, missing glyphs, images,
// painted paths and annotations all leave an empty page flagged for review.
export function isBlankPdfPage({fnArray, argsArray}: Operators): boolean {
  for (let i = 0; i < fnArray.length; i++) {
    const op = fnArray[i];
    if (op === SHOW_TEXT) {
      const [glyphs] = argsArray[i] as [(number | {unicode: string; isSpace?: boolean})[]];
      if (!glyphs.every(g => typeof g === 'number' || (g.isSpace && /^\s+$/.test(g.unicode)))) return false;
    } else if ((op >= STROKE && op <= LAST_FILL) || (op >= 45 && op <= 47) || op >= 62) {
      return false;
    }
  }
  return true;
}

const dot = /^[•●▪○∙\uf0b7]$/;
const prefixed = /^\s*(?:[•●▪○∙]|[-–]|\d+[.)]\s)/;

// Widely separated, short labels with matching type size. Require a row
// of three or another aligned row so title/date pairs stay untouched.
function labelRow(items: TextItem[]): string | undefined {
  const labels = items.filter(item => item.str.trim());
  if (labels.length < 2) return;
  const size = labels[0].transform[3];
  for (let i = 0; i < labels.length; i++) {
    const {str, transform} = labels[i];
    if (Math.abs(transform[3] - size) > 0.1 || size <= 0 ||
        !/^[\p{L}\p{N}][\p{L}\p{N} +#&./()-]{1,31}$/u.test(str.trim())) return;
    if (i) {
      const prev = labels[i-1];
      const gap = (transform[4] - prev.transform[4] - prev.width) / size;
      if (gap < 1.6 || (gap > 3 && i === 1)) return;
    }
  }
  return labels.map(item => item.str.trim()).join('  ');
}

function textLines(items: TextItem[], runs?: Map<string, string | null>): Line[] {
  const lines: Line[] = [];
  const rows = new Map<number, string>();
  for (let i = 0; i < items.length;) {
    const [, , c, d, x, y] = items[i].transform;
    let end = i + 1;
    while (end < items.length && items[end].transform[5] === y) {
      // A standalone dot from a different column may share this baseline.
      const dx = items[end].transform[4] - x;
      if (dx < 0 && dot.test(items[end].str.trim())) break;
      if (end === i + 1 && dot.test(items[i].str.trim()) && (dx < 0 || dx > 26)) break;
      end++;
    }
    const group = items.slice(i, end);
    i = end;
    const labels = group.length > 1 && labelRow(group);
    if (labels) rows.set(lines.length, labels);
    const text = group.map(({str}) => {
      if (runs && /\S\s+\S/.test(str)) {
        const literal = runs.get(str.replace(/\s/g, ''));
        if (literal && literal.length < str.length) return literal;
      }
      return str;
    }).join('').replace(/\uf0b7/g, '•');
    lines.push({ x, y, size: Math.hypot(c, d), text });
  }
  for (const [i, labels] of rows) {
    const {x, y, size} = lines[i];
    if (labels.split('  ').length >= 3 || [i-1, i+1].some(j =>
      rows.has(j) && Math.abs(x-lines[j].x) < 1 && Math.abs(y-lines[j].y) < size*3.5)) {
      lines[i].text = labels;
    }
  }
  return lines;
}

function linkMarkers(lines: Line[], marks: Mark[]) {
  const targets: Line[] = [];
  for (const line of lines) {
    const text = line.text.trim();
    if (dot.test(text)) {
      marks.push({ x: line.x, y: line.y, width: 0, drawn: false });
      line.text = '';
    } else if (text && !prefixed.test(text)) {
      targets.push(line);
    }
  }
  // Bound the comparison even if a malformed page contains thousands of dots.
  if (marks.length * targets.length > 500_000) return;
  const matches = new Map<Line, Mark>();
  for (const mark of marks) {
    let target: Line | undefined;
    for (const line of targets) {
      const gap = line.x - mark.x;
      const dy = mark.y - line.y;
      if (gap < 1 + mark.width/2 || gap > Math.min(26, line.size*2.8)) continue;
      if (mark.drawn ? dy < line.size*0.1 || dy > line.size*0.6 : Math.abs(dy) > line.size*0.28) continue;
      if (!target || line.x < target.x) target = line;
    }
    if (target && (!mark.drawn || !matches.has(target))) matches.set(target, mark);
  }
  // Require repeated aligned shapes before treating artwork as list structure.
  const aligned = Array.from(matches);
  for (const [line, mark] of aligned) {
    if (mark.drawn && !aligned.some(([other, m]) =>
      m.drawn && other !== line && Math.abs(m.width - mark.width) < 0.6 &&
      Math.abs((other.x - m.x) - (line.x - mark.x)) < 1 &&
      Math.abs(other.y - line.y) > line.size * 0.7)) continue;
    line.text = '• ' + line.text.trimStart();
  }
}

export async function readResumePage(page: ResumePdfPage, inspect: boolean) {
  const {items} = await page.getTextContent();
  let lines = textLines(items);
  let blank = false;
  let marks: Mark[] = [];
  const empty = !items.some(t => t.str.trim());
  const spaced = items.some(t => /(?:\b[a-z0-9]\s+){4}/i.test(t.str));
  const settings = (globalThis as {PDFJS?: {
    version: string; disableFontFace: boolean; isEvalSupported: boolean;
  }}).PDFJS;
  if (inspect && items.length <= 4096 && settings?.version === '1.10.100' &&
      (empty || spaced || lines.filter(l => prefixed.test(l.text)).length < 3)) {
    try {
      // The fork's font loader otherwise tries to create DOM nodes asynchronously
      // in Node/Workers. Leave these server-only switches disabled across requests.
      settings.disableFontFace = true;
      settings.isEvalSupported = false;
      const ops = await page.getOperatorList();
      if (ops.fnArray.length <= 120_000) {
        if (empty) blank = isBlankPdfPage(ops);
        else {
          if (spaced) lines = textLines(items, literalRuns(ops));
          marks = drawingMarks(ops);
        }
      }
    } catch {
      // Optional page graphics must never discard already extracted text.
    }
  }
  linkMarkers(lines, marks);
  return { text: lines.map(l => l.text).join('\n'), blank };
}
