import { existsSync } from 'node:fs';
import PDFDocument from 'pdfkit';

/**
 * Markdown → PDF 渲染（与服务端 Markdown 源文同源）。
 * 支持常见标题 / 列表 / 段落与引用编号；中文需 CJK 字体，按 YAI_PDF_FONT_PATH →
 * 系统 Noto / 文泉驿 → Helvetica 的顺序回退。
 */

const DEFAULT_FONT_CANDIDATES = [
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/truetype/wqy/wqy-microhei.ttc',
  '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/System/Library/Fonts/PingFang.ttc',
];

function resolveFontPath(explicit?: string): string | null {
  const candidates = [explicit?.trim(), process.env.YAI_PDF_FONT_PATH?.trim(), ...DEFAULT_FONT_CANDIDATES].filter(
    (item): item is string => Boolean(item),
  );
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

function registerFont(doc: PDFKit.PDFDocument, fontPath: string): string {
  const familyByFile: Array<[RegExp, string]> = [
    [/NotoSansCJK.*\.ttc$/i, 'NotoSansCJKsc-Regular'],
    [/NotoSerifCJK.*\.ttc$/i, 'NotoSerifCJKsc-Regular'],
    [/NotoSansCJK.*\.otf$/i, 'NotoSansCJKsc-Regular'],
  ];
  for (const [pattern, family] of familyByFile) {
    if (pattern.test(fontPath)) {
      try {
        doc.registerFont('body', fontPath, family);
        return 'body';
      } catch {
        // 尝试无 family 注册
      }
    }
  }
  try {
    doc.registerFont('body', fontPath);
    return 'body';
  } catch {
    return 'Helvetica';
  }
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1 ($2)')
    .trim();
}

export interface RenderPdfOptions {
  title?: string;
  fontPath?: string;
}

export async function renderMarkdownToPdf(markdown: string, options: RenderPdfOptions = {}): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 56, bottom: 56, left: 56, right: 56 },
    info: { Title: options.title ?? 'YAI-Agent Export', Creator: 'YAI-Agent' },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const completed = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const fontPath = resolveFontPath(options.fontPath);
  const fontName = fontPath ? registerFont(doc, fontPath) : 'Helvetica';
  doc.font(fontName).fillColor('#111827').fontSize(11);

  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '');
    if (!line.trim()) {
      doc.moveDown(0.6);
      continue;
    }
    if (line.startsWith('### ')) {
      doc.moveDown(0.4).fontSize(12.5).fillColor('#111827').text(stripInlineMarkdown(line.slice(4)), { lineGap: 3 });
      doc.fontSize(11);
      continue;
    }
    if (line.startsWith('## ')) {
      doc.moveDown(0.5).fontSize(14.5).fillColor('#111827').text(stripInlineMarkdown(line.slice(3)), { lineGap: 4 });
      doc.fontSize(11);
      continue;
    }
    if (line.startsWith('# ')) {
      doc.moveDown(0.2).fontSize(19).fillColor('#111827').text(stripInlineMarkdown(line.slice(2)), { lineGap: 6 });
      doc.fontSize(11);
      continue;
    }
    if (/^\s*(?:[-*]|\d+\.)\s+/.test(line)) {
      const content = stripInlineMarkdown(line.replace(/^\s*/, ''));
      doc.fontSize(11).fillColor('#111827').text(content, { indent: 12, lineGap: 2 });
      continue;
    }
    doc.fontSize(11).fillColor('#111827').text(stripInlineMarkdown(line), { lineGap: 2 });
  }
  doc.end();
  return completed;
}
