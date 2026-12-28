import { sanitizeResumePlainText } from './resume-plain-text';

type Format = 'pdf' | 'docx';
type Paragraph = {
  kind: 'title' | 'heading' | 'body' | 'bullet';
  text: string;
  before: number;
};

const section = /^(?:(?:professional|career|executive) summary|summary|profile|objective|(?:professional |work |relevant )?experience|employment history|(?:technical |key |core )?skills|core competencies|education|projects|certifications|awards|achievements|languages|interests|references):?$/i;

function paragraphs(text: string): Paragraph[] {
  const result: Paragraph[] = [];
  let gap = false;
  // Remove XML-invalid characters, including lone surrogates, before packaging.
  const clean = text.normalize('NFC').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]/gu, '');
  for (const raw of clean.split(/\r\n?|\n|\u2028|\u2029/)) {
    const line = raw.trim().replace(/[ \t]+/g, ' ');
    if (!line) {
      gap = true;
      continue;
    }
    const bullet = /^(?:[-*+–—] |[•●▪◦‣·]\s*)/u.exec(line);
    const value = line.slice(bullet?.[0].length ?? 0);
    const content = value.replace(/^#{1,6}\s+/, '').replace(/\*\*(.+?)\*\*/g, '$1').trim();
    if (!content) continue;
    const first = !result.length;
    const heading = section.test(content) || /^#{1,6} /.test(value) ||
      /^\*\*.+\*\*$/.test(value) || (!first && /^[A-Z][A-Z &/()-]{2,54}:?$/.test(content));
    // Keep dates, salutations and opening sentences at body size in letters.
    const title = first && !section.test(content) && content.length <= 60 &&
      !/^(?:dear|hi|hello|to|re|subject|greetings)\b/i.test(content) &&
      /^[\p{L}\p{M}][\p{L}\p{M} .’'-]*$/u.test(content) && !content.endsWith('.');
    const kind = bullet ? 'bullet' : title ? 'title' : heading ? 'heading' : 'body';
    const before = first ? 0 : kind === 'heading' ? 12 : gap ? 9 : kind === 'bullet' ? 3 : 4;
    result.push({ kind, text: content, before });
    gap = false;
  }
  if (!result.length) throw new Error('Add some text before exporting.');
  return result;
}

function typography(kind: Paragraph['kind']) {
  if (kind === 'title') return { size: 22, color: '172F49', bold: true };
  if (kind === 'heading') return { size: 12, color: '136662', bold: true };
  return { size: 11, color: '243446', bold: false };
}

// Built-in Helvetica cannot encode arbitrary Unicode. Preserve Latin-1 names
// and avoid silently deleting a name written in a different script.
function pdfText(text: string) {
  const normalized = text.replace(/₹/g, 'INR ').replace(/€/g, 'EUR ').replace(/…/g, '...')
    .replace(/[^\x20-\x7e\xa1-\xff]+/gu, (part) => {
      const decomposed = part.normalize('NFKD').replace(/\p{M}/gu, '');
      const ascii = sanitizeResumePlainText(decomposed);
      if (/\p{L}/u.test(decomposed) && !/[a-z]/i.test(ascii)) {
        throw new Error('The PDF font cannot display this script. Download DOCX to preserve the text.');
      }
      return ascii;
    });
  return normalized.trim();
}

async function pdf(rows: Paragraph[]): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true, putOnlyUsedFonts: true });
  const margin = 50;
  const width = doc.internal.pageSize.getWidth() - 2 * margin;
  const bottom = doc.internal.pageSize.getHeight() - margin;
  let y = margin;

  for (const row of rows) {
    const { size, color, bold } = typography(row.kind);
    const indent = row.kind === 'bullet' ? 15 : 0;
    const leading = size * 1.38;
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor('#' + color);
    const lines: string[] = doc.splitTextToSize(pdfText(row.text), width - indent - 6);
    // Keep headings with their content and short bullets together. Long
    // paragraphs can span as many sheets as necessary.
    const reserve = bold ? lines.length * leading + 35 :
      (lines.length <= 4 ? lines.length : 2) * leading;
    y += row.before;
    if (y + reserve > bottom && reserve <= bottom - margin) {
      doc.addPage();
      y = margin;
    }
    for (let i = 0; i < lines.length; i++) {
      const needed = lines.length - i === 2 && i > 1 ? 2 : 1;
      if (y + needed * leading > bottom) {
        doc.addPage();
        y = margin;
      }
      if (indent && i === 0) doc.text('-', margin, y + size);
      doc.text(lines[i], margin + indent, y + size);
      y += leading;
    }
    if (row.kind === 'heading') {
      doc.setDrawColor('#B6CEC9').setLineWidth(0.6).line(margin, y, margin + width, y);
      y += 2;
    }
  }
  return doc.output('blob');
}

const wordNS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const relNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const docxMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function wordParagraph(row: Paragraph) {
  const { size, color, bold } = typography(row.kind);
  const content = row.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const heading = row.kind === 'heading';
  return `<w:p><w:pPr>
    ${bold ? '<w:keepNext/>' : ''}
    <w:widowControl/>
    ${row.kind === 'bullet' ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ''}
    ${heading ? '<w:pBdr><w:bottom w:val="single" w:sz="5" w:space="2" w:color="B6CEC9"/></w:pBdr>' : ''}
    <w:spacing w:before="${row.before * 20}" w:after="0" w:line="282" w:lineRule="auto"/>
    ${heading ? '<w:outlineLvl w:val="0"/>' : ''}
  </w:pPr><w:r><w:rPr>
    <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>
    ${bold ? '<w:b/>' : ''}<w:color w:val="${color}"/><w:sz w:val="${size * 2}"/>
  </w:rPr><w:t>${content}</w:t></w:r></w:p>`;
}

async function docx(rows: Paragraph[]): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const relationships = (type: string, target: string) =>
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="${relNS}/${type}" Target="${target}"/>
    </Relationships>`;
  zip.file('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    <Override PartName="/word/document.xml" ContentType="${docxMime}.main+xml"/>
    <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
  </Types>`);
  zip.file('_rels/.rels', relationships('officeDocument', 'word/document.xml'));
  zip.file('word/_rels/document.xml.rels', relationships('numbering', 'numbering.xml'));
  zip.file('word/numbering.xml', `<w:numbering xmlns:w="${wordNS}">
    <w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0">
      <w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/>
      <w:pPr><w:tabs><w:tab w:val="num" w:pos="300"/></w:tabs><w:ind w:left="300" w:hanging="300"/></w:pPr>
      <w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr>
    </w:lvl></w:abstractNum>
    <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
  </w:numbering>`);
  zip.file('word/document.xml', `<w:document xmlns:w="${wordNS}"><w:body>
    ${rows.map(wordParagraph).join('')}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000" w:header="500" w:footer="500" w:gutter="0"/>
    </w:sectPr>
  </w:body></w:document>`);
  return zip.generateAsync({ type: 'blob', mimeType: docxMime, compression: 'DEFLATE' });
}

export async function buildDocument(text: string, format: Format): Promise<Blob> {
  const rows = paragraphs(text);
  return format === 'pdf' ? pdf(rows) : docx(rows);
}

function safeFilename(filename: string, format: Format): string {
  const name = filename.normalize('NFKC').split(/[\\/]/).pop() ?? '';
  let stem = name.replace(/[\p{C}<>:"|?*]/gu, '').trim()
    .replace(/(?:\.(?:pdf|docx?))+$/i, '').replace(/^[. ]+|[. ]+$/g, '');
  stem = Array.from(stem).slice(0, 60).join('').replace(/[. ]+$/, '');
  if (!stem || /^(?:con|prn|aux|nul|com\d|lpt\d|conin\$|conout\$) *(?:\.|$)/i.test(stem)) stem = 'Application';
  return stem + '.' + format;
}

export async function downloadDocument(text: string, filename: string, format: Format): Promise<void> {
  const blob = await buildDocument(text, format);
  const link = document.createElement('a');
  link.download = safeFilename(filename, format);
  link.href = URL.createObjectURL(blob);
  try {
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    // Allow browsers time to start consuming the Blob after the click.
    setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
  }
}
