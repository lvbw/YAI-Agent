import {
  MAX_UPLOAD_BYTES,
  MIME_BY_EXTENSION,
  documentExtension,
  normalizeMime,
  type SupportedDocumentExtension,
} from '@yai/shared';

const DEFAULT_MIME: Record<SupportedDocumentExtension, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  txt: 'text/plain',
};

export type AttachmentValidation =
  | { ok: true; extension: SupportedDocumentExtension; mime: string }
  | { ok: false; code: 'UNSUPPORTED_FILE_TYPE' | 'FILE_TOO_LARGE' | 'UPLOAD_INVALID'; message: string };

/** 提问 / 上传前在本机拦截格式与大小（与 shared 契约一致：PDF / Word / TXT，≤20MB）。 */
export function validatePickedDocument(input: { name: string; mimeType?: string | null; sizeBytes: number }): AttachmentValidation {
  const extension = documentExtension(input.name);
  if (!extension) {
    return { ok: false, code: 'UNSUPPORTED_FILE_TYPE', message: '仅支持 PDF / Word（.doc、.docx）/ TXT 文件' };
  }
  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0) {
    return { ok: false, code: 'UPLOAD_INVALID', message: '无法读取文件大小，请重新选择文件' };
  }
  if (input.sizeBytes > MAX_UPLOAD_BYTES) {
    return { ok: false, code: 'FILE_TOO_LARGE', message: '单个文件不能超过 20MB' };
  }
  const allowed = MIME_BY_EXTENSION[extension];
  const incoming = normalizeMime(input.mimeType ?? '');
  if (incoming && allowed.includes(incoming)) {
    return { ok: true, extension, mime: incoming };
  }
  if (!incoming || incoming === 'application/octet-stream') {
    return { ok: true, extension, mime: DEFAULT_MIME[extension] };
  }
  return { ok: false, code: 'UNSUPPORTED_FILE_TYPE', message: '文件扩展名与类型不匹配，请选择 PDF / Word / TXT 文件' };
}

export const PICKER_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'text/plain',
];
