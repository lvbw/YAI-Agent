import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AuthSessionResponse, ChatStreamEvent } from '@yai/shared';
import { buildApp } from '../../src/app';
import type { Repositories } from '../../src/db/repositories';
import { loadEnv, type Env } from '../../src/env';
import type { EmbeddingProvider } from '../../src/modules/documents/embedding';
import type { ModelGateway } from '../../src/modules/models/model-gateway';
import type { ContentFetcher, SearchProvider } from '../../src/modules/research/search-provider';
import { LocalObjectStorage, type ObjectStorage } from '../../src/storage/storage';
import { createInMemoryRepositories } from './in-memory-repositories';

export function makeTestEnv(overrides: Record<string, string> = {}): Env {
  return loadEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    MOCK_DELAY_MS: '0',
    AUTH_CODE_SECRET: 'test-auth-code-secret',
    ...overrides,
  });
}

export function tempStorageDir(prefix = 'yai-agent-test-'): string {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

export interface CreateTestAppOptions {
  envOverrides?: Record<string, string>;
  repositories?: Repositories;
  storage?: ObjectStorage;
  embedding?: EmbeddingProvider;
  search?: SearchProvider;
  fetcher?: ContentFetcher;
  gateway?: ModelGateway;
}

export async function createTestApp(options: CreateTestAppOptions = {}): Promise<{
  app: FastifyInstance;
  repositories: Repositories;
  storage: ObjectStorage;
  env: Env;
}> {
  const storageDir = options.envOverrides?.YAI_STORAGE_DIR ?? tempStorageDir();
  const env = makeTestEnv({ YAI_STORAGE_DIR: storageDir, ...options.envOverrides });
  const repositories = options.repositories ?? createInMemoryRepositories();
  const storage = options.storage ?? new LocalObjectStorage(storageDir);
  const app = await buildApp({
    env,
    logger: false,
    repositories,
    storage,
    ...(options.embedding ? { embedding: options.embedding } : {}),
    ...(options.search ? { search: options.search } : {}),
    ...(options.fetcher ? { fetcher: options.fetcher } : {}),
    ...(options.gateway ? { gateway: options.gateway } : {}),
  });
  return { app, repositories, storage, env };
}

export function parseSse(body: string): ChatStreamEvent[] {
  return body
    .split('\n\n')
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const dataLine = block.split('\n').find((line) => line.startsWith('data: '));
      if (!dataLine) throw new Error(`Missing data line in block: ${block}`);
      return JSON.parse(dataLine.slice(6)) as ChatStreamEvent;
    });
}

export function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

export async function login(
  app: FastifyInstance,
  target = '13800009001',
  channel: 'phone' | 'email' = 'phone',
): Promise<AuthSessionResponse> {
  const codeResponse = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/code',
    payload: { channel, target },
  });
  if (codeResponse.statusCode !== 200) {
    throw new Error(`auth code failed: ${codeResponse.statusCode} ${codeResponse.body}`);
  }
  const { devCode } = codeResponse.json() as { devCode: string };
  const verified = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/verify',
    payload: { channel, target, code: devCode },
  });
  if (verified.statusCode !== 200) {
    throw new Error(`auth verify failed: ${verified.statusCode} ${verified.body}`);
  }
  return verified.json() as AuthSessionResponse;
}

export async function chat(
  app: FastifyInstance,
  payload: Record<string, unknown>,
  token: string,
) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/chat/stream',
    headers: bearer(token),
    payload,
  });
}

export interface UploadInput {
  name: string;
  mime: string;
  content: Buffer | string;
  sessionId?: string;
}

export async function presignUpload(app: FastifyInstance, token: string, input: UploadInput) {
  const buffer = Buffer.isBuffer(input.content) ? input.content : Buffer.from(input.content, 'utf8');
  const presign = await app.inject({
    method: 'POST',
    url: '/api/v1/uploads/presign',
    headers: bearer(token),
    payload: {
      name: input.name,
      mime: input.mime,
      sizeBytes: buffer.length,
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    },
  });
  const body = presign.statusCode === 200 ? (presign.json() as {
    attachment: { id: string };
    upload: { url: string; headers: Record<string, string> };
  }) : null;
  const put = body
    ? await app.inject({
        method: 'PUT',
        url: body.upload.url,
        headers: body.upload.headers,
        payload: buffer,
      })
    : null;
  return { presign, body, put, buffer };
}

export async function uploadDocument(app: FastifyInstance, token: string, input: UploadInput) {
  const { presign, body, put } = await presignUpload(app, token, input);
  if (presign.statusCode !== 200 || !body || !put) {
    return { presign, body, put, complete: null, attachmentId: '' };
  }
  const complete = await app.inject({
    method: 'POST',
    url: `/api/v1/uploads/${body.attachment.id}/complete`,
    headers: bearer(token),
  });
  return { presign, body, put, complete, attachmentId: body.attachment.id };
}

export function deltaText(events: ChatStreamEvent[]): string {
  return events
    .filter((event) => event.type === 'delta')
    .map((event) => (event.type === 'delta' ? event.text : ''))
    .join('');
}
