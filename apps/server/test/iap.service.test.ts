import { describe, expect, it } from 'vitest';
import {
  encodeMockIapReceipt,
  PRO_PRODUCT_IDS,
  type MockIapPurchasePayload,
  type SubscriptionVerifyRequest,
} from '@yai/shared';
import { QuotaService } from '../src/modules/quota/quota.service';
import { SubscriptionService } from '../src/modules/subscriptions/subscription.service';
import { MockIapVerifier } from '../src/modules/subscriptions/mock-iap-provider';
import {
  IapProviderError,
  type IapProviderMap,
  type IapVerifier,
} from '../src/modules/subscriptions/iap-provider';
import { createInMemoryRepositories } from './helpers/in-memory-repositories';
import { bearer, createTestApp, login } from './helpers/test-app';

const PRODUCT_IDS = [PRO_PRODUCT_IDS.monthly, PRO_PRODUCT_IDS.yearly];

function setup(options: { providers?: Partial<IapProviderMap> } = {}) {
  let current = new Date('2026-12-25T08:00:00.000Z');
  const repositories = createInMemoryRepositories();
  const quota = new QuotaService({
    repository: repositories.quota,
    freeMonthly: 100,
    proMonthly: 1200,
    now: () => current,
  });
  const providers: IapProviderMap = {
    apple: new MockIapVerifier({ provider: 'apple', productIds: PRODUCT_IDS }),
    google: new MockIapVerifier({ provider: 'google', productIds: PRODUCT_IDS }),
    ...options.providers,
  };
  const subscriptions = new SubscriptionService({
    subscriptions: repositories.subscriptions,
    users: repositories.users,
    quota,
    providers,
    now: () => current,
  });
  return {
    repositories,
    quota,
    subscriptions,
    now: () => current,
    advanceSeconds: (seconds: number) => {
      current = new Date(current.getTime() + seconds * 1000);
    },
    setNow: (date: Date) => {
      current = date;
    },
  };
}

function appleReceipt(payload: MockIapPurchasePayload): string {
  return encodeMockIapReceipt(payload);
}

function googleToken(payload: MockIapPurchasePayload): string {
  return encodeMockIapReceipt(payload);
}

const basePurchase: MockIapPurchasePayload = {
  productId: PRO_PRODUCT_IDS.monthly,
  originalTransactionId: 'orig-1',
  transactionId: 'tx-1',
  expiresInSeconds: 3600,
};

describe('SubscriptionService (mock IAP provider)', () => {
  it('verifies an Apple receipt, upgrades user + quota to Pro and writes a single adjust ledger entry', async () => {
    const { repositories, quota, subscriptions } = setup();
    const userId = 'usr_iap_1';
    await quota.charge(userId, 5);

    const result = await subscriptions.verify(userId, {
      provider: 'apple',
      receipt: appleReceipt(basePurchase),
      productId: PRO_PRODUCT_IDS.monthly,
    });

    expect(result.ok).toBe(true);
    expect(result.subscription).toMatchObject({
      provider: 'apple',
      originalTransactionId: 'orig-1',
      plan: 'pro',
      status: 'active',
    });
    expect(result.entitlement).toMatchObject({
      plan: 'pro',
      active: true,
      provider: 'apple',
      originalTransactionId: 'orig-1',
      status: 'active',
    });
    expect(result.quota).toMatchObject({ plan: 'pro', total: 1200, used: 5, remaining: 1195 });
    expect((await repositories.users.findById(userId))?.plan).toBe('pro');

    // 重复校验同一收据幂等：不重复加额度、不重复写 adjust 流水
    const repeated = await subscriptions.verify(userId, {
      provider: 'apple',
      receipt: appleReceipt(basePurchase),
    });
    expect(repeated.quota).toMatchObject({ plan: 'pro', total: 1200, used: 5, remaining: 1195 });
    expect(repeated.entitlement.originalTransactionId).toBe('orig-1');
    const ledger = await repositories.quota.listLedger(userId);
    expect(ledger.filter((entry) => entry.reason === 'adjust')).toHaveLength(1);
    expect((await repositories.subscriptions.listByUser(userId))).toHaveLength(1);
  });

  it('verifies a Google purchaseToken and keeps the latest expiry for out-of-order snapshots', async () => {
    const { repositories, subscriptions, advanceSeconds } = setup();
    const userId = 'usr_iap_google';
    await repositories.users.ensure(userId);

    const first = await subscriptions.verify(userId, {
      provider: 'google',
      purchaseToken: googleToken({
        ...basePurchase,
        originalTransactionId: 'google-orig-1',
        productId: PRO_PRODUCT_IDS.yearly,
        expiresInSeconds: 30 * 86_400,
      }),
    });
    expect(first.entitlement).toMatchObject({ plan: 'pro', active: true, provider: 'google' });

    // 乱序的旧快照（更早到期）不应回退已记录的到期时间与 Pro 状态
    advanceSeconds(60);
    const stale = await subscriptions.verify(userId, {
      provider: 'google',
      purchaseToken: googleToken({
        ...basePurchase,
        originalTransactionId: 'google-orig-1',
        productId: PRO_PRODUCT_IDS.yearly,
        expiresInSeconds: 3600,
      }),
    });
    expect(stale.entitlement).toMatchObject({ plan: 'pro', active: true });
    expect(stale.subscription.expiresAt).toBe(first.subscription.expiresAt);
    expect((await repositories.subscriptions.listByUser(userId))[0]?.expiresAt?.toISOString()).toBe(
      first.subscription.expiresAt,
    );
  });

  it('maps invalid receipts, product mismatch and expired / revoked purchases without granting Pro', async () => {
    const { quota, subscriptions, advanceSeconds } = setup();
    const userId = 'usr_iap_bad';
    await subscriptions.verify(userId, {
      provider: 'apple',
      receipt: appleReceipt(basePurchase),
    });

    // 无效收据
    await expect(
      subscriptions.verify(userId, { provider: 'apple', receipt: 'not-a-mock-receipt' }),
    ).rejects.toMatchObject({
      code: 'SUBSCRIPTION_RECEIPT_INVALID',
      statusCode: 400,
      details: { provider: 'apple' },
    });

    // 商品不在 Pro 商品列表 / 与期望商品不一致
    await expect(
      subscriptions.verify(userId, {
        provider: 'apple',
        receipt: appleReceipt({ ...basePurchase, originalTransactionId: 'orig-other', productId: 'other.product' }),
      }),
    ).rejects.toMatchObject({ code: 'SUBSCRIPTION_PRODUCT_MISMATCH', statusCode: 400 });
    await expect(
      subscriptions.verify(userId, {
        provider: 'apple',
        receipt: appleReceipt({ ...basePurchase, originalTransactionId: 'orig-other-2' }),
        productId: PRO_PRODUCT_IDS.yearly,
      }),
    ).rejects.toMatchObject({ code: 'SUBSCRIPTION_PRODUCT_MISMATCH', statusCode: 400 });

    // 新用户购买已过期 / 已撤销凭证：记录状态但不授予 Pro
    const expiredUser = 'usr_iap_expired';
    const expired = await subscriptions.verify(expiredUser, {
      provider: 'apple',
      receipt: appleReceipt({
        ...basePurchase,
        originalTransactionId: 'orig-expired',
        expiresInSeconds: -10,
      }),
    });
    expect(expired.subscription.status).toBe('expired');
    expect(expired.entitlement).toMatchObject({ plan: 'free', active: false });
    expect(expired.quota).toMatchObject({ plan: 'free', total: 100 });

    const revoked = await subscriptions.verify(expiredUser, {
      provider: 'google',
      purchaseToken: googleToken({
        ...basePurchase,
        originalTransactionId: 'orig-revoked',
        status: 'revoked',
      }),
    });
    expect(revoked.subscription.status).toBe('revoked');
    expect(revoked.entitlement.active).toBe(false);

    // 原用户仍为 Pro（过期 / 撤销凭证不影响已有有效订阅）
    expect((await quota.getSummary(userId)).plan).toBe('pro');
  });

  it('rejects binding the same store transaction to another account with 409', async () => {
    const { subscriptions } = setup();
    await subscriptions.verify('usr_owner', {
      provider: 'apple',
      receipt: appleReceipt(basePurchase),
    });
    await expect(
      subscriptions.verify('usr_other', {
        provider: 'apple',
        receipt: appleReceipt(basePurchase),
      }),
    ).rejects.toMatchObject({
      code: 'SUBSCRIPTION_OWNERSHIP_CONFLICT',
      statusCode: 409,
      details: { provider: 'apple' },
    });
  });

  it('restores purchases idempotently and computes entitlement from the longest active subscription', async () => {
    const { repositories, subscriptions } = setup();
    const userId = 'usr_restore';
    const receipt = encodeMockIapReceipt({
      purchases: [
        { ...basePurchase, originalTransactionId: 'restore-1', expiresInSeconds: 3600 },
        {
          ...basePurchase,
          originalTransactionId: 'restore-2',
          productId: PRO_PRODUCT_IDS.yearly,
          expiresInSeconds: 90 * 86_400,
        },
        {
          ...basePurchase,
          originalTransactionId: 'restore-old',
          expiresInSeconds: -3600,
        },
      ],
    });

    const restored = await subscriptions.restore(userId, { provider: 'apple', receipt });
    expect(restored.ok).toBe(true);
    expect(restored.restored).toBe(3);
    expect(restored.subscriptions).toHaveLength(3);
    expect(restored.entitlement).toMatchObject({
      plan: 'pro',
      active: true,
      originalTransactionId: 'restore-2',
      provider: 'apple',
    });
    expect(restored.quota.plan).toBe('pro');

    const again = await subscriptions.restore(userId, { provider: 'apple', receipt });
    expect(again.restored).toBe(3);
    expect((await repositories.subscriptions.listByUser(userId))).toHaveLength(3);
    expect(
      (await repositories.quota.listLedger(userId)).filter((entry) => entry.reason === 'adjust'),
    ).toHaveLength(1);

    // Google 恢复购买支持多个 purchaseToken
    const googleRestore = await subscriptions.restore('usr_restore_google', {
      provider: 'google',
      purchaseTokens: [
        googleToken({ ...basePurchase, originalTransactionId: 'g-1', expiresInSeconds: 3600 }),
        googleToken({
          ...basePurchase,
          originalTransactionId: 'g-2',
          expiresInSeconds: 40 * 86_400,
        }),
      ],
    });
    expect(googleRestore.restored).toBe(2);
    expect(googleRestore.entitlement.originalTransactionId).toBe('g-2');
  });

  it('rejects restore when any purchase belongs to another account (no partial writes)', async () => {
    const { subscriptions } = setup();
    await subscriptions.verify('usr_restore_owner', {
      provider: 'apple',
      receipt: appleReceipt({ ...basePurchase, originalTransactionId: 'owned-1' }),
    });
    const receipt = encodeMockIapReceipt({
      purchases: [
        { ...basePurchase, originalTransactionId: 'fresh-1' },
        { ...basePurchase, originalTransactionId: 'owned-1' },
      ],
    });
    await expect(subscriptions.restore('usr_restore_other', { provider: 'apple', receipt })).rejects.toMatchObject({
      code: 'SUBSCRIPTION_OWNERSHIP_CONFLICT',
      statusCode: 409,
    });
  });

  it('downgrades to Free after expiry on status / entitlement sync and keeps usage', async () => {
    const { repositories, subscriptions, advanceSeconds } = setup();
    const userId = 'usr_expire';
    const expiresAt = '2026-12-25T08:02:00.000Z';
    const expiringPurchase: MockIapPurchasePayload = {
      productId: PRO_PRODUCT_IDS.monthly,
      originalTransactionId: 'orig-expiring',
      transactionId: 'tx-expiring',
      expiresAt,
    };
    await subscriptions.verify(userId, {
      provider: 'apple',
      receipt: appleReceipt(expiringPurchase),
    });
    expect((await subscriptions.getStatus(userId)).entitlement).toMatchObject({ plan: 'pro', active: true });

    advanceSeconds(121);
    const status = await subscriptions.getStatus(userId);
    expect(status.entitlement).toMatchObject({ plan: 'free', active: false });
    expect(status.subscriptions[0]?.status).toBe('expired');
    expect(status.quota).toMatchObject({ plan: 'free', total: 100 });
    expect((await repositories.users.findById(userId))?.plan).toBe('free');

    // 后续再次校验同一已过期收据：不重新升级 / 不重复写 adjust
    const reverified = await subscriptions.verify(userId, {
      provider: 'apple',
      receipt: appleReceipt(expiringPurchase),
    });
    expect(reverified.entitlement).toMatchObject({ plan: 'free', active: false });
    const adjusts = (await repositories.quota.listLedger(userId)).filter((entry) => entry.reason === 'adjust');
    expect(adjusts).toHaveLength(2);
    expect(adjusts.map((entry) => entry.meta?.plan).sort()).toEqual(['free', 'pro']);
  });

  it('maps provider failures to stable API error codes without leaking provider details', async () => {
    const failing: IapVerifier = {
      verify: async () => {
        throw new IapProviderError('provider_unavailable', '应用商店收据校验服务暂时不可用，请稍后重试', {
          retryable: true,
          reason: 'network',
        });
      },
      restore: async () => {
        throw new IapProviderError('provider_error', '应用商店收据校验失败', {
          retryable: false,
          reason: 'http_401',
        });
      },
    };
    const { subscriptions } = setup({ providers: { apple: failing } });
    await expect(
      subscriptions.verify('usr_err', { provider: 'apple', receipt: 'anything' }),
    ).rejects.toMatchObject({
      code: 'SUBSCRIPTION_PROVIDER_UNAVAILABLE',
      statusCode: 502,
      actions: ['retry'],
      details: { provider: 'apple', reason: 'network' },
    });
    await expect(subscriptions.restore('usr_err', { provider: 'apple', receipt: 'anything' })).rejects.toMatchObject({
      code: 'SUBSCRIPTION_PROVIDER_ERROR',
      statusCode: 502,
      details: { provider: 'apple', reason: 'http_401' },
    });
  });
});

describe('subscription & account HTTP routes', () => {
  async function verifyRequest(payload: SubscriptionVerifyRequest) {
    const ctx = await createTestApp();
    const session = await login(ctx.app, '13800005001');
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/subscriptions/verify',
      headers: bearer(session.token),
      payload,
    });
    return { ...ctx, session, response };
  }

  it('requires login and rejects extra fields such as apiKey', async () => {
    const { app } = await createTestApp();
    const anonymous = await app.inject({
      method: 'POST',
      url: '/api/v1/subscriptions/verify',
      payload: { provider: 'apple', receipt: 'x' },
    });
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.json().error.code).toBe('UNAUTHORIZED');

    const session = await login(app, '13800005002');
    const extra = await app.inject({
      method: 'POST',
      url: '/api/v1/subscriptions/verify',
      headers: bearer(session.token),
      payload: { provider: 'apple', receipt: appleReceipt(basePurchase), apiKey: 'sk-nope' },
    });
    expect(extra.statusCode).toBe(400);
    expect(extra.json().error.code).toBe('INVALID_REQUEST');
    await app.close();
  });

  it('verifies, exposes status, restores and updates quota/ledger through HTTP', async () => {
    const ctx = await verifyRequest({
      provider: 'apple',
      receipt: appleReceipt(basePurchase),
      productId: PRO_PRODUCT_IDS.monthly,
    });
    const { app, session, response, repositories } = ctx;
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toMatchObject({
      ok: true,
      subscription: { provider: 'apple', originalTransactionId: 'orig-1', plan: 'pro', status: 'active' },
      entitlement: { plan: 'pro', active: true, originalTransactionId: 'orig-1' },
      quota: { plan: 'pro', total: 1200, remaining: 1200 },
    });
    // 响应与错误中不包含收据原文
    expect(JSON.stringify(body)).not.toContain('mock_iap');

    const quota = await app.inject({ method: 'GET', url: '/api/v1/quota', headers: bearer(session.token) });
    expect(quota.json()).toMatchObject({ plan: 'pro', total: 1200 });

    const status = await app.inject({ method: 'GET', url: '/api/v1/subscriptions', headers: bearer(session.token) });
    expect(status.statusCode).toBe(200);
    expect(status.json()).toMatchObject({
      ok: true,
      entitlement: { plan: 'pro', active: true },
      subscriptions: [{ originalTransactionId: 'orig-1' }],
    });

    // 重复 verify 幂等
    const repeated = await app.inject({
      method: 'POST',
      url: '/api/v1/subscriptions/verify',
      headers: bearer(session.token),
      payload: { provider: 'apple', receipt: appleReceipt(basePurchase) },
    });
    expect(repeated.statusCode).toBe(200);

    const ledger = await app.inject({ method: 'GET', url: '/api/v1/quota/ledger', headers: bearer(session.token) });
    expect(ledger.statusCode).toBe(200);
    const entries = ledger.json().entries as Array<{ reason: string; meta?: { plan?: string } }>;
    expect(entries.filter((entry) => entry.reason === 'adjust')).toHaveLength(1);
    expect(entries[0]).toMatchObject({ reason: 'adjust' });

    const invalidLimit = await app.inject({
      method: 'GET',
      url: '/api/v1/quota/ledger?limit=999',
      headers: bearer(session.token),
    });
    expect(invalidLimit.statusCode).toBe(400);

    const restore = await app.inject({
      method: 'POST',
      url: '/api/v1/subscriptions/restore',
      headers: bearer(session.token),
      payload: {
        provider: 'google',
        purchaseTokens: [
          googleToken({
            ...basePurchase,
            originalTransactionId: 'google-restore-1',
            productId: PRO_PRODUCT_IDS.yearly,
            expiresInSeconds: 86_400,
          }),
        ],
      },
    });
    expect(restore.statusCode).toBe(200);
    expect(restore.json()).toMatchObject({
      ok: true,
      restored: 1,
      entitlement: { plan: 'pro', active: true, provider: 'google' },
    });
    expect((await repositories.subscriptions.listByUser(session.user.id)).length).toBe(2);
    await app.close();
  });
});
