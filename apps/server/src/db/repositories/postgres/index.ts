import type { Pool } from 'pg';
import type { Repositories } from '../types';
import { createPostgresUserRepository } from './users';
import { createPostgresSessionRepository } from './sessions';
import { createPostgresMessageRepository } from './messages';
import { createPostgresArtifactRepository } from './artifacts';
import { createPostgresAttachmentRepository } from './attachments';
import { createPostgresDocumentChunkRepository } from './document-chunks';
import { createPostgresQuotaRepository } from './quota';
import { createPostgresShareRepository } from './shares';
import { createPostgresSubscriptionRepository } from './subscriptions';
import { createPostgresAuthRepository } from './auth';
import { createPostgresGuestRepository } from './guest';
import { createPostgresPersonalizationRepository } from './personalization';

export function createPostgresRepositories(pool: Pool): Repositories {
  return {
    users: createPostgresUserRepository(pool),
    sessions: createPostgresSessionRepository(pool),
    messages: createPostgresMessageRepository(pool),
    artifacts: createPostgresArtifactRepository(pool),
    attachments: createPostgresAttachmentRepository(pool),
    documentChunks: createPostgresDocumentChunkRepository(pool),
    quota: createPostgresQuotaRepository(pool),
    shares: createPostgresShareRepository(pool),
    subscriptions: createPostgresSubscriptionRepository(pool),
    auth: createPostgresAuthRepository(pool),
    guest: createPostgresGuestRepository(pool),
    personalization: createPostgresPersonalizationRepository(pool),
  };
}

export { createPostgresUserRepository } from './users';
export { createPostgresSessionRepository } from './sessions';
export { createPostgresMessageRepository } from './messages';
export { createPostgresArtifactRepository } from './artifacts';
export { createPostgresAttachmentRepository } from './attachments';
export { createPostgresDocumentChunkRepository } from './document-chunks';
export { createPostgresQuotaRepository } from './quota';
export { createPostgresShareRepository } from './shares';
export { createPostgresSubscriptionRepository } from './subscriptions';
export { createPostgresAuthRepository } from './auth';
export { createPostgresGuestRepository } from './guest';
export { createPostgresPersonalizationRepository } from './personalization';
