import path from 'node:path';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import type { Env } from '../env';

/**
 * 对象存储抽象：附件字节与产物文件统一走这里。
 * 当前提供本地磁盘实现（零外部依赖）；S3 兼容驱动待凭据与环境就绪后接入。
 */
export interface ObjectStorage {
  readonly driver: string;
  put(key: string, data: Buffer, contentType?: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  exists(key: string): Promise<boolean>;
  delete(key: string): Promise<void>;
}

function resolveSafePath(root: string, key: string): string {
  const normalizedRoot = path.resolve(root);
  const target = path.resolve(normalizedRoot, key);
  if (target !== normalizedRoot && !target.startsWith(`${normalizedRoot}${path.sep}`)) {
    throw new Error(`非法的存储 key: ${key}`);
  }
  return target;
}

export class LocalObjectStorage implements ObjectStorage {
  readonly driver = 'local';
  private readonly root: string;

  constructor(root: string) {
    this.root = path.resolve(root);
  }

  async put(key: string, data: Buffer): Promise<void> {
    const target = resolveSafePath(this.root, key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, data);
  }

  async get(key: string): Promise<Buffer | null> {
    const target = resolveSafePath(this.root, key);
    try {
      return await readFile(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async exists(key: string): Promise<boolean> {
    const target = resolveSafePath(this.root, key);
    try {
      await stat(target);
      return true;
    } catch {
      return false;
    }
  }

  async delete(key: string): Promise<void> {
    const target = resolveSafePath(this.root, key);
    await rm(target, { force: true });
  }
}

export function createStorage(env: Env): ObjectStorage {
  const root = env.YAI_STORAGE_DIR.trim() || path.resolve(process.cwd(), 'data/storage');
  return new LocalObjectStorage(root);
}
