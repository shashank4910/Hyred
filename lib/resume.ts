import mammoth from 'mammoth';
import pdfParse from 'pdf-parse-fork';
import { isBlankPdfPage, readResumePage, type ResumePdfPage } from './resume-pdf';
import WordExtractor from 'word-extractor';

const wordExtractor = new WordExtractor();

/**
 * Parse a resume buffer based on its mime type, filename, or file signature.
 * Returns plain text suitable for embedding.
 */
export async function parseResume(args: {
  buffer: Buffer;
  filename: string;
  mimeType?: string;
  pageWords?: number[];
}): Promise<string> {
  const lower = args.filename.toLowerCase();
  const mime = args.mimeType ?? '';

  if (
    lower.endsWith('.pdf') ||
    mime === 'application/pdf' ||
    isPdfBuffer(args.buffer)
  ) {
    return await parsePdfBuffer(args.buffer, args.pageWords);
  }

  if (
    lower.endsWith('.docx') ||
    mime ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    isDocxBuffer(args.buffer)
  ) {
    return await parseDocx(args.buffer);
  }

  if (
    (lower.endsWith('.doc') && !lower.endsWith('.docx')) ||
    mime === 'application/msword' ||
    isLegacyDocBuffer(args.buffer)
  ) {
    const doc = await wordExtractor.extract(args.buffer);
    return cleanWhitespace(doc.getBody() ?? '');
  }

  if (lower.endsWith('.txt') || mime.startsWith('text/')) {
    return cleanWhitespace(args.buffer.toString('utf8'));
  }

  throw new Error(
    `Unsupported file type. Upload .pdf, .doc, .docx, or .txt (got ${args.filename}).`,
  );
}

function isPdfBuffer(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer.subarray(0, 4).toString() === '%PDF';
}

/**
 * Primary: pdf-parse-fork. Fallback: unpdf (modern pdf.js) for PDFs that
 * trip "bad XRef entry" / "Illegal character" on the older parser.
 */
async function parsePdfBuffer(buffer: Buffer, pageWords?: number[]): Promise<string> {
  try {
    const counts: number[] = [];
    const blank = new Set<number>();
    // This fork passes its first argument straight through to getDocument.
    // Disable browser Image decoding before requesting any drawing operators.
    const parse = pdfParse as unknown as (
      source: { data: Uint8Array; nativeImageDecoderSupport: 'none' },
      options: { pagerender(page: ResumePdfPage): Promise<string> },
    ) => ReturnType<typeof pdfParse>;
    const inspect = canInspectPdf(buffer);
    // The legacy reader can read beyond a pooled Buffer's byte range.
    const data = new Uint8Array(buffer);
    const result = await parse({ data, nativeImageDecoderSupport: 'none' }, {
      async pagerender(page) {
        const index = page.pageNumber - 1;
        const content = await readResumePage(page, inspect && index < 8);
        counts[index] = content.text.match(/\S+/g)?.length ?? 0;
        if (content.blank) blank.add(index);
        return content.text;
      },
    });
    const text = cleanWhitespace(result.text ?? '');
    if (text.length >= 50) {
      // The fork silently skips failed pages. Trim only a proven-blank suffix.
      let end = result.numpages;
      while (blank.has(end - 1)) end--;
      if (pageWords) for (let i = 0; i < end; i++) pageWords.push(counts[i] ?? 0);
      return text;
    }
  } catch (e) {
    console.warn(
      '[resume] pdf-parse-fork failed, trying unpdf:',
      (e as Error).message,
    );
  }

  const text = await extractPdfTextWithUnpdf(buffer, pageWords);
  if (text.length < 50) {
    throw new Error(
      'Could not read enough text from this PDF. If it is a scanned/image PDF, export a text PDF or .docx and try again.',
    );
  }
  return text;
}

// Operator lists can decode large embedded images even on a text-only request.
// Keep the regular text path for large files, scans and image-heavy exports.
function canInspectPdf(buffer: Buffer): boolean {
  if (buffer.length > 1024 * 1024) return false;
  let dimensions = 0;
  for (const match of buffer.toString('latin1').matchAll(/\/(?:Width|Height)\s*(\d+)/g)) {
    dimensions += Number(match[1]) ** 2;
    if (dimensions > 8_000_000) return false;
  }
  return true;
}

async function extractPdfTextWithUnpdf(buffer: Buffer, pageWords?: number[]): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const doc = await getDocumentProxy(new Uint8Array(buffer));
  try {
    const { text } = await extractText(doc);
    if (pageWords) {
      let end = text.length;
      if (end <= 8 && !text[end - 1]?.trim() && canInspectPdf(buffer)) {
        try {
          while (end && !text[end - 1].trim()) {
            const page = await doc.getPage(end);
            if (!isBlankPdfPage(await page.getOperatorList())) break;
            end--;
          }
        } catch {
          // Keep the unreadable page at its original index.
        }
      }
      for (let i = 0; i < end; i++) pageWords.push(text[i].match(/\S+/g)?.length ?? 0);
    }
    return cleanWhitespace(text.join('\n'));
  } finally {
    await doc.loadingTask.destroy();
  }
}

/** ZIP / OOXML (modern Word .docx). */
function isDocxBuffer(buffer: Buffer): boolean {
  return buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;
}

/** OLE compound document (legacy Word .doc). */
function isLegacyDocBuffer(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0
  );
}

/**
 * Parse a DOCX buffer using mammoth's HTML output to preserve bullet/list markers.
 * mammoth.extractRawText strips all formatting — including bullet characters — so we
 * use convertToHtml instead to get list structure, then convert to plain text while
 * preserving list markers with "- " prefixes.
 */
async function parseDocx(buffer: Buffer): Promise<string> {
  try {
    const htmlResult = await mammoth.convertToHtml({ buffer });
    const html = htmlResult.value ?? '';

    if (hasListItems(html)) {
      return cleanWhitespace(docxHtmlToPlainText(html));
    }
  } catch {
    // convertToHtml failed — fall through to extractRawText
  }

  // Fall back to raw text (faster path, no bullet markers though)
  const rawResult = await mammoth.extractRawText({ buffer });
  return cleanWhitespace(rawResult.value ?? '');
}

/** Check if HTML from mammoth contains list items. */
function hasListItems(html: string): boolean {
  return /<li>/i.test(html);
}

/**
 * Convert mammoth's HTML output to plain text while preserving bullet markers.
 *
 * - Prepends "- " to each list item so findBulletLines() can detect them
 * - Strips all other HTML tags
 * - Unescapes common HTML entities
 */
function docxHtmlToPlainText(html: string): string {
  let text = html;

  // Detach list containers — add blank lines around lists
  text = text.replace(/<\/ol>/gi, '\n');
  text = text.replace(/<\/ul>/gi, '\n');

  // Turn each list item into a bullet line
  // Use <li[^>]*> to handle attributes like <li class="tab1">
  text = text.replace(/<li[^>]*>/gi, '- ');
  text = text.replace(/<\/li>/gi, '\n');

  // Paragraphs become double-newlines (same as extractRawText)
  text = text.replace(/<\/p>/gi, '\n\n');

  // Line breaks
  text = text.replace(/<br\s*\/?>/gi, '\n');

  // Strip remaining HTML tags
  text = text.replace(/<[^>]+>/g, '');

  // Unescape HTML entities comprehensively
  text = text.replace(/&(?:amp|#38);/g, '&');
  text = text.replace(/&(?:lt|#60);/g, '<');
  text = text.replace(/&(?:gt|#62);/g, '>');
  text = text.replace(/&(?:quot|#34);/g, '"');
  text = text.replace(/&(?:apos|#39);/g, "'");
  text = text.replace(/&nbsp;|&#160;|&#xa0;/g, ' ');
  text = text.replace(/&mdash;|&#8212;|&#x2014;/g, '—');
  text = text.replace(/&ndash;|&#8211;|&#x2013;/g, '–');
  text = text.replace(/&hellip;|&#8230;|&#x2026;/g, '…');
  text = text.replace(/&laquo;|&#171;|&#xab;/g, '«');
  text = text.replace(/&raquo;|&#187;|&#xbb;/g, '»');
  text = text.replace(/&copy;|&#169;|&#xa9;/g, '©');
  text = text.replace(/&reg;|&#174;|&#xae;/g, '®');
  // Fallback: decode any remaining numeric HTML entities
  text = text.replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code, 10)));
  text = text.replace(/&#x([0-9a-fA-F]+);/g, (_, code) => String.fromCharCode(parseInt(code, 16)));

  return text.trim();
}

function cleanWhitespace(s: string): string {
  return s
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
