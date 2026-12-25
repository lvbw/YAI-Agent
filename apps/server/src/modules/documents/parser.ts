import JSZip from 'jszip';
import WordExtractor from 'word-extractor';
import { extractText, getDocumentProxy } from 'unpdf';
import { documentExtension, ERROR_CODES, normalizeMime, type SupportedDocumentExtension } from '@yai/shared';
import { AppError } from '../../lib/errors';

/**
 * 文档解析：PDF（逐页）、Word（.docx 按段落；.doc 按正文段落）、TXT（按段落）。
 * 每个解析块保留真实页码（PDF 1-based）或段落编号（1-based），供分块与引用定位。
 */
export type DocumentKind = SupportedDocumentExtension;

export interface ParsedBlock {
  /** PDF 真实页码（从 1 开始）；非分页格式为 null。 */
  page: number | null;
  /** 段落编号（从 1 开始）；PDF 为页内段落编号。 */
  paragraph: number | null;
  text: string;
}

export interface ParsedDocument {
  kind: DocumentKind;
  pageCount: number | null;
  blocks: ParsedBlock[];
}

const MIME_EXTENSION_MAP: Record<string, DocumentKind> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/msword': 'doc',
  'text/plain': 'txt',
};

function resolveKind(file: { name: string; mime: string }): DocumentKind {
  const byName = documentExtension(file.name);
  if (byName) return byName;
  const byMime = MIME_EXTENSION_MAP[normalizeMime(file.mime)];
  if (byMime) return byMime;
  throw new AppError(ERROR_CODES.UNSUPPORTED_FILE_TYPE, '仅支持 PDF / Word（doc、docx）/ TXT 文件', {
    statusCode: 415,
  });
}

function normalizeText(input: string): string {
  return input
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function collapseBlock(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}

/** 将一段文本按空行拆成段落；若没有空行但有多个非空行，则按行拆分。 */
function splitParagraphs(text: string): string[] {
  const normalized = normalizeText(text);
  if (!normalized) return [];
  let parts = normalized
    .split(/\n\s*\n/)
    .map(collapseBlock)
    .filter(Boolean);
  if (parts.length <= 1 && normalized.includes('\n')) {
    const lines = normalized
      .split('\n')
      .map(collapseBlock)
      .filter(Boolean);
    if (lines.length > 1) parts = lines;
  }
  return parts;
}

function parseTxt(buffer: Buffer): ParsedDocument {
  const decoded = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  const nulCount = (decoded.match(/\u0000/g) ?? []).length;
  if (decoded.length > 0 && nulCount / decoded.length > 0.01) {
    throw new AppError(ERROR_CODES.INDEXING_FAILED, 'TXT 解析失败：文件包含二进制内容', { statusCode: 422 });
  }
  const paragraphs = splitParagraphs(decoded.replace(/^\ufeff/, ''));
  if (paragraphs.length === 0) {
    throw new AppError(ERROR_CODES.INDEXING_FAILED, 'TXT 解析失败：文件没有可用文本', { statusCode: 422 });
  }
  const blocks = paragraphs.map((text, index) => ({ page: null, paragraph: index + 1, text }));
  return { kind: 'txt', pageCount: null, blocks };
}

async function parsePdf(buffer: Buffer): Promise<ParsedDocument> {
  if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new AppError(ERROR_CODES.INDEXING_FAILED, 'PDF 解析失败：文件不是合法的 PDF', { statusCode: 422 });
  }
  let proxy: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
  try {
    proxy = await getDocumentProxy(new Uint8Array(buffer));
    const result = await extractText(proxy, { mergePages: false });
    const pages = Array.isArray(result.text) ? result.text : [result.text];
    const totalPages = result.totalPages ?? pages.length;
    if (totalPages > 5000) {
      throw new AppError(ERROR_CODES.INDEXING_FAILED, 'PDF 页数超过上限（5000 页）', { statusCode: 422 });
    }
    const blocks: ParsedBlock[] = [];
    pages.forEach((pageText, pageIndex) => {
      const paragraphs = splitParagraphs(pageText ?? '');
      paragraphs.forEach((text, paragraphIndex) => {
        blocks.push({ page: pageIndex + 1, paragraph: paragraphIndex + 1, text });
      });
    });
    if (blocks.length === 0) {
      throw new AppError(ERROR_CODES.INDEXING_FAILED, 'PDF 未解析出文本（可能是扫描件或加密文件）', {
        statusCode: 422,
      });
    }
    return { kind: 'pdf', pageCount: totalPages, blocks };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(ERROR_CODES.INDEXING_FAILED, 'PDF 解析失败：文件损坏、加密或格式不受支持', {
      statusCode: 422,
    });
  } finally {
    const destroyable = proxy as unknown as { destroy?: () => Promise<void> } | undefined;
    await destroyable?.destroy?.().catch(() => undefined);
  }
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractDocxParagraphs(xml: string): string[] {
  const paragraphs: string[] = [];
  const paragraphRegex = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
  for (const match of xml.matchAll(paragraphRegex)) {
    const inner = match[1] ?? '';
    let text = '';
    const tokenRegex = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\s*\/>/g;
    for (const token of inner.matchAll(tokenRegex)) {
      if (token[1] !== undefined) text += decodeXmlEntities(token[1]);
      else if (token[0].startsWith('<w:tab')) text += ' ';
      else text += '\n';
    }
    const collapsed = collapseBlock(text);
    if (collapsed) paragraphs.push(collapsed);
  }
  return paragraphs;
}

async function parseDocx(buffer: Buffer): Promise<ParsedDocument> {
  try {
    const zip = await JSZip.loadAsync(buffer);
    const file = zip.file('word/document.xml');
    if (!file) {
      throw new AppError(ERROR_CODES.INDEXING_FAILED, 'Word 解析失败：缺少 word/document.xml', { statusCode: 422 });
    }
    const xml = await file.async('string');
    const paragraphs = extractDocxParagraphs(xml);
    if (paragraphs.length === 0) {
      throw new AppError(ERROR_CODES.INDEXING_FAILED, 'Word 解析失败：文档没有可用文本', { statusCode: 422 });
    }
    return {
      kind: 'docx',
      pageCount: null,
      blocks: paragraphs.map((text, index) => ({ page: null, paragraph: index + 1, text })),
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(ERROR_CODES.INDEXING_FAILED, 'Word 解析失败：文件损坏或格式不受支持', {
      statusCode: 422,
    });
  }
}

async function parseLegacyDoc(buffer: Buffer): Promise<ParsedDocument> {
  try {
    const extractor = new WordExtractor();
    const document = await extractor.extract(buffer);
    const paragraphs = splitParagraphs(document.getBody());
    if (paragraphs.length === 0) {
      throw new AppError(ERROR_CODES.INDEXING_FAILED, 'Word 解析失败：文档没有可用文本', { statusCode: 422 });
    }
    return {
      kind: 'doc',
      pageCount: null,
      blocks: paragraphs.map((text, index) => ({ page: null, paragraph: index + 1, text })),
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(ERROR_CODES.INDEXING_FAILED, 'Word（.doc）解析失败：文件损坏或格式不受支持', {
      statusCode: 422,
    });
  }
}

export async function parseDocument(buffer: Buffer, file: { name: string; mime: string }): Promise<ParsedDocument> {
  if (buffer.length === 0) {
    throw new AppError(ERROR_CODES.INDEXING_FAILED, '文件内容为空', { statusCode: 422 });
  }
  const kind = resolveKind(file);
  if (kind === 'txt') return parseTxt(buffer);
  if (kind === 'pdf') return parsePdf(buffer);
  if (kind === 'docx') return parseDocx(buffer);
  return parseLegacyDoc(buffer);
}
