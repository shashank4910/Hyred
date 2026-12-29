import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jsPDF } from 'jspdf';
import { parseResume } from '../../lib/resume';
import { readResumePage } from '../../lib/resume-pdf';

function documentWithText() {
  const doc = new jsPDF({ unit: 'pt' });
  doc.setFontSize(11);
  doc.text('Ordinary paragraph describing the work of a quality engineer.', 50, 60);
  return doc;
}

async function extract(doc: jsPDF) {
  const pageWords: number[] = [];
  const buffer = Buffer.from(doc.output('arraybuffer'));
  const text = await parseResume({ buffer, filename: 'synthetic.pdf', pageWords });
  return { text, pageWords };
}

test('recovers drawn dots, dashes and a detached glyph on their actual lines', async () => {
  const doc = documentWithText();
  doc.circle(45, 96.5, 1.5, 'F');
  doc.text('First result', 55, 100);
  doc.text('continued without a marker', 55, 114);
  doc.circle(45, 126.5, 1.5, 'F');
  doc.text('Second result', 55, 130);
  doc.rect(44, 146, 4, 1, 'F');
  doc.text('Third result', 55, 150);
  doc.rect(44, 166, 4, 1, 'F');
  doc.text('Fourth result', 55, 170);
  // The detached marker is last in content order, before the text visually.
  doc.text('Final result', 55, 190);
  doc.text('Another unmarked paragraph', 55, 210);
  doc.text('•', 45, 189);
  const { text } = await extract(doc);
  assert.deepEqual(text.split('\n').filter(line => line.startsWith('•')), [
    '• First result', '• Second result', '• Third result', '• Fourth result', '• Final result',
  ]);
  assert.match(text, /\ncontinued without a marker\n/);
});

test('does not infer lists from indentation, a decorative dot, or unrelated markers', async () => {
  const doc = documentWithText();
  doc.circle(45, 96.5, 1.5, 'F');
  doc.text('Indented prose', 55, 100);
  doc.text('Still prose', 55, 120);
  doc.text('•', 420, 119);
  doc.text('•', 45, 200);
  doc.text('Far away text', 350, 200);
  const { text } = await extract(doc);
  assert.doesNotMatch(text, /•/);
  assert.match(text, /Indented prose\nStill prose/);
});

test('trims only the blank suffix, retaining internal blanks and painted pages at real indices', async () => {
  const doc = documentWithText();
  doc.addPage();
  doc.addPage();
  doc.text('After the gap', 45, 70);
  doc.addPage();
  doc.rect(20, 20, 200, 100, 'F');
  doc.addPage();
  doc.text(' ', 20, 70);
  doc.addPage();
  const { pageWords } = await extract(doc);
  assert.deepEqual(pageWords, [9, 0, 3, 0]);
});

test('separates widely spaced labels without changing titles, ordinary spaces or adjacent runs', async () => {
  const doc = documentWithText();
  doc.text('Release', 45, 100);
  doc.text('Manager', 45 + doc.getTextWidth('Release'), 100);
  doc.text('Experience', 45, 120);
  doc.text('2024', 400, 120);
  for (const [y, labels] of [[140, ['Tool A', 'Tool B']], [160, ['Tool C ', 'Tool D']]] as const) {
    doc.text(labels[0], 45, y);
    doc.text(labels[1], 45 + doc.getTextWidth(labels[0]) + 20, y);
  }
  const { text } = await extract(doc);
  assert.match(text, /quality engineer\.\nReleaseManager\nExperience2024\nTool A  Tool B\nTool C  Tool D$/);
});

test('keeps extracted text and treats a failed graphics inspection as unknown', async () => {
  const page = {
    pageNumber: 1,
    async getTextContent() {
      return {items: [{ str: 'Readable', width: 50, transform: [11,0,0,11,50,100] }]};
    },
    async getOperatorList(): Promise<never> { throw new Error('No graphics available'); },
  };
  assert.deepEqual(await readResumePage(page, true), { text: 'Readable', blank: false });
  assert.deepEqual(await readResumePage({...page, async getTextContent() { return {items: []}; }}, true),
    { text: '', blank: false });
});

test('uses actual glyph spacing for tracked headings and contacts', async () => {
  const doc = documentWithText();
  const lines = ['EDUCATION', 'PROFESSIONAL EXPERIENCE', 'demo@example.test', '+01-1234567890'];
  // Each glyph is tracked by 0.105 em. PDF.js inserts spaces inside words.
  for (const [i, line] of lines.entries()) {
    const glyphs = Array.from(line, c => '(' + c + ')').join(' -105 ');
    const stream = doc.internal as typeof doc.internal & {write(s: string): void};
    stream.write('BT /F1 11 Tf 1 0 0 1 50 ' + (700 - 20*i) + ' Tm [' + glyphs + '] TJ ET');
  }
  const { text } = await extract(doc);
  assert.deepEqual(text.split('\n').slice(1), lines);
});
