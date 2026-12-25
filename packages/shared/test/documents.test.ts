import { describe, expect, it } from 'vitest';
import {
  documentExtension,
  MIME_BY_EXTENSION,
  MAX_UPLOAD_BYTES,
  normalizeMime,
  SourceSchema,
  UploadPresignRequestSchema,
} from '../src';

describe('document contracts', () => {
  it('validates presign input strictly and enforces the 20MB limit', () => {
    const valid = UploadPresignRequestSchema.safeParse({
      name: 'report.pdf',
      mime: 'application/pdf',
      sizeBytes: 1024,
      sessionId: 's1',
    });
    expect(valid.success).toBe(true);

    expect(
      UploadPresignRequestSchema.safeParse({ name: 'a.txt', mime: 'text/plain', sizeBytes: 0 }).success,
    ).toBe(false);
    expect(
      UploadPresignRequestSchema.safeParse({
        name: 'big.pdf',
        mime: 'application/pdf',
        sizeBytes: MAX_UPLOAD_BYTES + 1,
      }).success,
    ).toBe(false);
    // strictObject 拒绝 apiKey 等额外字段
    expect(
      UploadPresignRequestSchema.safeParse({
        name: 'a.txt',
        mime: 'text/plain',
        sizeBytes: 10,
        apiKey: 'sk-should-be-rejected',
      }).success,
    ).toBe(false);
  });

  it('resolves supported extensions and normalized MIME types', () => {
    expect(documentExtension('Report.PDF')).toBe('pdf');
    expect(documentExtension('notes.docx')).toBe('docx');
    expect(documentExtension('legacy.doc')).toBe('doc');
    expect(documentExtension('readme.txt')).toBe('txt');
    expect(documentExtension('archive.exe')).toBeNull();
    expect(normalizeMime('Text/Plain; charset=utf-8')).toBe('text/plain');
    expect(MIME_BY_EXTENSION.pdf).toContain('application/pdf');
  });

  it('accepts page or paragraph citations with attachment binding on sources', () => {
    const pageSource = SourceSchema.parse({
      id: 'chunk-1',
      title: 'report.pdf · 第 2 页',
      page: 2,
      attachmentId: 'att-1',
      quote: '原文摘录',
    });
    expect(pageSource.page).toBe(2);

    const paragraphSource = SourceSchema.parse({
      id: 'chunk-2',
      title: 'notes.txt · 段落 3',
      paragraph: 3,
      attachmentId: 'att-2',
      quote: '原文摘录',
    });
    expect(paragraphSource.paragraph).toBe(3);
    expect(SourceSchema.safeParse({ id: 'x', title: 't', page: 0 }).success).toBe(false);
  });
});
