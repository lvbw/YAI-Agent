import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { safeFileName } from '../core/format';

export type ShareTextResult = { mode: 'shared'; fileName: string } | { mode: 'copied'; fileName: string };
export type ShareBytesResult = { mode: 'shared' | 'saved'; fileName: string; uri: string };

function cacheFile(fileName: string): File {
  const safe = safeFileName(fileName, 'yai-export.txt');
  const file = new File(Paths.cache, safe);
  if (file.exists) file.delete();
  return file;
}

async function writeAndMaybeShare(
  fileName: string,
  content: string | Uint8Array,
  mimeType: string,
  dialogTitle: string,
): Promise<{ fileName: string; uri: string; shared: boolean }> {
  const file = cacheFile(fileName);
  await file.write(content);
  const available = await Sharing.isAvailableAsync();
  if (available) {
    await Sharing.shareAsync(file.uri, { mimeType, dialogTitle });
  }
  return { fileName: file.name, uri: file.uri, shared: available };
}

/** 导出文本 / JSON：优先系统分享，不可用时复制到剪贴板。 */
export async function shareTextExport(fileName: string, content: string, mimeType: string): Promise<ShareTextResult> {
  const result = await writeAndMaybeShare(fileName, content, mimeType, '导出 YAI 数据');
  if (result.shared) return { mode: 'shared', fileName: result.fileName };
  await Clipboard.setStringAsync(content);
  return { mode: 'copied', fileName: result.fileName };
}

/** 导出二进制产物（PDF 等）：写入缓存后调用系统分享。 */
export async function shareBytesExport(fileName: string, bytes: Uint8Array, mimeType: string): Promise<ShareBytesResult> {
  const result = await writeAndMaybeShare(fileName, bytes, mimeType, '导出产物');
  return {
    mode: result.shared ? 'shared' : 'saved',
    fileName: result.fileName,
    uri: result.uri,
  };
}

export async function copyText(text: string): Promise<void> {
  await Clipboard.setStringAsync(text);
}
