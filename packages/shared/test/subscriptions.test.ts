import { describe, expect, it } from 'vitest';
import {
  CreateSessionRequestSchema,
  ListMessagesQuerySchema,
  ListQuotaLedgerQuerySchema,
  ListSessionsQuerySchema,
  UpdateSessionRequestSchema,
} from '../src/account';
import { CreateShareRequestSchema } from '../src/share';
import {
  DEFAULT_PRO_PRODUCT_IDS,
  SubscriptionEntitlementSchema,
  SubscriptionRestoreRequestSchema,
  SubscriptionVerifyRequestSchema,
  decodeMockIapReceipt,
  encodeMockIapReceipt,
} from '../src/subscriptions';

describe('subscription & account contracts', () => {
  it('validates Apple / Google verify requests strictly and rejects apiKey', () => {
    expect(
      SubscriptionVerifyRequestSchema.safeParse({ provider: 'apple', receipt: 'base64-receipt' }).success,
    ).toBe(true);
    expect(
      SubscriptionVerifyRequestSchema.safeParse({
        provider: 'google',
        purchaseToken: 'token-123',
        productId: 'yai.pro.monthly',
      }).success,
    ).toBe(true);
    expect(
      SubscriptionVerifyRequestSchema.safeParse({
        provider: 'apple',
        receipt: 'x',
        apiKey: 'sk-should-be-rejected',
      }).success,
    ).toBe(false);
    expect(
      SubscriptionVerifyRequestSchema.safeParse({ provider: 'apple', receipt: 'x', provider2: 'x' }).success,
    ).toBe(false);
    expect(SubscriptionVerifyRequestSchema.safeParse({ provider: 'amazon', receipt: 'x' }).success).toBe(false);
    expect(SubscriptionVerifyRequestSchema.safeParse({ provider: 'google', purchaseToken: '' }).success).toBe(false);
  });

  it('validates restore requests (Apple receipt / Google token list)', () => {
    expect(SubscriptionRestoreRequestSchema.safeParse({ provider: 'apple', receipt: 'r' }).success).toBe(true);
    expect(
      SubscriptionRestoreRequestSchema.safeParse({ provider: 'google', purchaseTokens: ['t1', 't2'] }).success,
    ).toBe(true);
    expect(
      SubscriptionRestoreRequestSchema.safeParse({ provider: 'google', purchaseTokens: [] }).success,
    ).toBe(false);
    expect(
      SubscriptionRestoreRequestSchema.safeParse({ provider: 'apple', receipt: 'r', extra: 1 }).success,
    ).toBe(false);
  });

  it('encodes and decodes mock IAP receipts with a required mock prefix', () => {
    expect(DEFAULT_PRO_PRODUCT_IDS).toEqual(['yai.pro.monthly', 'yai.pro.yearly']);
    const payload = {
      purchases: [
        {
          productId: 'yai.pro.monthly',
          originalTransactionId: 'orig-1',
          expiresInSeconds: 3600,
        },
      ],
    };
    const encoded = encodeMockIapReceipt(payload);
    expect(encoded.startsWith('mock_iap:')).toBe(true);
    expect(decodeMockIapReceipt(encoded)).toEqual(payload);
    expect(decodeMockIapReceipt('base64-real-receipt')).toBeNull();
    expect(decodeMockIapReceipt('mock_iap:%E0%A4%A')).toBeNull();
  });

  it('validates entitlement shape and session request schemas strictly', () => {
    expect(
      SubscriptionEntitlementSchema.safeParse({
        plan: 'pro',
        active: true,
        provider: 'apple',
        originalTransactionId: 'orig-1',
        status: 'active',
        expiresAt: '2027-01-24T10:00:00.000Z',
      }).success,
    ).toBe(true);
    expect(
      SubscriptionEntitlementSchema.safeParse({
        plan: 'gold',
        active: true,
        provider: 'apple',
        originalTransactionId: 'orig-1',
        status: 'active',
        expiresAt: null,
      }).success,
    ).toBe(false);
    expect(
      CreateSessionRequestSchema.safeParse({ id: 'session_1234', agentId: 'general', title: '标题' }).success,
    ).toBe(true);
    expect(CreateSessionRequestSchema.safeParse({ agentId: 'writing' }).success).toBe(false);
    expect(CreateSessionRequestSchema.safeParse({ agentId: 'general', apiKey: 'sk' }).success).toBe(false);
    expect(UpdateSessionRequestSchema.safeParse({ title: null }).success).toBe(true);
    expect(UpdateSessionRequestSchema.safeParse({ title: ' ' }).success).toBe(false);
    expect(UpdateSessionRequestSchema.safeParse({}).success).toBe(false);
    expect(ListSessionsQuerySchema.safeParse({ agentId: 'research', limit: '20' }).success).toBe(true);
    expect(ListSessionsQuerySchema.safeParse({ agentId: 'research', limit: '20', cursor: 'abc' }).success).toBe(
      true,
    );
    expect(ListSessionsQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(ListSessionsQuerySchema.safeParse({ unknown: 'x' }).success).toBe(false);
    expect(ListSessionsQuerySchema.safeParse({ cursor: '' }).success).toBe(false);

    expect(ListMessagesQuerySchema.safeParse({ limit: '50', cursor: 'page-2' }).success).toBe(true);
    expect(ListMessagesQuerySchema.safeParse({ limit: 201 }).success).toBe(false);
    expect(ListMessagesQuerySchema.safeParse({ cursor: 'x', apiKey: 'sk' }).success).toBe(false);

    expect(ListQuotaLedgerQuerySchema.safeParse({ limit: '50', cursor: 'page-2' }).success).toBe(true);
    expect(ListQuotaLedgerQuerySchema.safeParse({ limit: 999 }).success).toBe(false);
    expect(ListQuotaLedgerQuerySchema.safeParse({ unknown: 'x' }).success).toBe(false);

    // 分享请求：hideAttachments 只允许布尔值；仍严格拒绝额外字段 / apiKey
    expect(
      CreateShareRequestSchema.safeParse({
        title: '分享',
        messages: [{ role: 'user', text: '你好' }],
        hideAttachments: true,
      }).success,
    ).toBe(true);
    expect(
      CreateShareRequestSchema.safeParse({
        title: '分享',
        messages: [{ role: 'user', text: '你好' }],
        hideAttachments: 'yes',
      }).success,
    ).toBe(false);
    expect(
      CreateShareRequestSchema.safeParse({
        title: '分享',
        messages: [{ role: 'user', text: '你好' }],
        apiKey: 'sk-should-not-pass',
      }).success,
    ).toBe(false);
  });
});
