import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { PICKER_MIME_TYPES } from '../core/attachments';

export interface PickedDocument {
  name: string;
  uri: string;
  mimeType?: string;
  sizeBytes?: number;
}

/** 打开系统文件选择器，只显示 PDF / Word / TXT。 */
export async function pickDocumentAsset(): Promise<PickedDocument | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: PICKER_MIME_TYPES,
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!asset) return null;
  return {
    name: asset.name,
    uri: asset.uri,
    ...(asset.mimeType ? { mimeType: asset.mimeType } : {}),
    ...(typeof asset.size === 'number' ? { sizeBytes: asset.size } : {}),
  };
}

export async function readPickedDocumentBytes(uri: string): Promise<Uint8Array> {
  const file = new File(uri);
  const bytes = await file.bytes();
  return bytes;
}

export async function pickedDocumentSize(asset: PickedDocument): Promise<number> {
  if (typeof asset.sizeBytes === 'number' && asset.sizeBytes > 0) return asset.sizeBytes;
  try {
    return new File(asset.uri).size ?? 0;
  } catch {
    return 0;
  }
}
