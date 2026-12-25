import { ERROR_CODES } from '@yai/shared';
import { AppError } from '../../lib/errors';
import type { ParsedBlock } from './parser';

export interface DocumentChunkDraft {
  page: number | null;
  paragraph: number | null;
  content: string;
}

export interface ChunkOptions {
  chunkSize: number;
  overlap: number;
  maxChunks?: number;
}

const BOUNDARY_CHARS = new Set(['。', '！', '？', '!', '?', '；', ';', '.', '\n']);

function splitBlock(text: string, chunkSize: number, overlap: number): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  if (normalized.length <= chunkSize) return [normalized];

  const chunks: string[] = [];
  let start = 0;
  while (start < normalized.length) {
    let end = Math.min(normalized.length, start + chunkSize);
    if (end < normalized.length) {
      const minEnd = start + Math.max(1, Math.floor(chunkSize * 0.6));
      for (let cursor = end; cursor >= minEnd; cursor -= 1) {
        if (BOUNDARY_CHARS.has(normalized[cursor - 1] ?? '')) {
          end = cursor;
          break;
        }
      }
    }
    const content = normalized.slice(start, end).trim();
    if (content) chunks.push(content);
    if (end >= normalized.length) break;
    start = Math.max(start + 1, end - overlap);
  }
  return chunks;
}

/**
 * 分块：不跨页 / 不跨解析块（页码与段落永远真实），块内按目标长度与句子边界切分并保留重叠。
 */
export function chunkBlocks(blocks: ParsedBlock[], options: ChunkOptions): DocumentChunkDraft[] {
  const { chunkSize, overlap } = options;
  const maxChunks = options.maxChunks ?? 5000;
  if (overlap >= chunkSize) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, '分块重叠必须小于分块大小', { statusCode: 500 });
  }
  const drafts: DocumentChunkDraft[] = [];
  for (const block of blocks) {
    for (const content of splitBlock(block.text, chunkSize, overlap)) {
      drafts.push({ page: block.page, paragraph: block.paragraph, content });
      if (drafts.length > maxChunks) {
        throw new AppError(ERROR_CODES.INDEXING_FAILED, `文档分块数量超过上限（${maxChunks}），请拆分后上传`, {
          statusCode: 422,
        });
      }
    }
  }
  return drafts;
}

/** 生成可追溯的原文摘录：始终是分块内容的精确子串（不加省略号）。 */
export function extractQuote(content: string, maxChars = 120): string {
  const normalized = content.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  const slice = normalized.slice(0, maxChars);
  const boundary = Math.max(
    slice.lastIndexOf('。'),
    slice.lastIndexOf('！'),
    slice.lastIndexOf('？'),
    slice.lastIndexOf('；'),
  );
  if (boundary >= Math.floor(maxChars * 0.5)) return slice.slice(0, boundary + 1);
  return slice;
}
