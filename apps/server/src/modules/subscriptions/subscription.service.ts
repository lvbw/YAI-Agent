import {
  ERROR_CODES,
  type IapProvider,
  type PlanId,
  type QuotaSummary,
  type SubscriptionEntitlement,
  type SubscriptionRestoreRequest,
  type SubscriptionRestoreResponse,
  type SubscriptionStatusResponse,
  type SubscriptionSummary,
  type SubscriptionVerifyRequest,
  type SubscriptionVerifyResponse,
} from '@yai/shared';
import { AppError } from '../../lib/errors';
import type {
  SubscriptionRecord,
  SubscriptionRepository,
  SubscriptionStatus,
  UserRepository,
} from '../../db/repositories';
import type { QuotaService } from '../quota/quota.service';
import {
  IapProviderError,
  type IapProviderMap,
  type IapVerifier,
  type StorePurchase,
} from './iap-provider';

export interface SubscriptionServiceOptions {
  subscriptions: SubscriptionRepository;
  users: UserRepository;
  quota: QuotaService;
  providers: IapProviderMap;
  now?: () => Date;
}

function toSummary(record: SubscriptionRecord): SubscriptionSummary {
  return {
    provider: record.provider as IapProvider,
    originalTransactionId: record.originalTransactionId,
    plan: record.plan,
    status: record.status,
    expiresAt: record.expiresAt ? record.expiresAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function buildEntitlement(active: SubscriptionRecord | undefined, plan: PlanId): SubscriptionEntitlement {
  if (!active) {
    return {
      plan,
      active: false,
      provider: null,
      originalTransactionId: null,
      status: null,
      expiresAt: null,
    };
  }
  return {
    plan,
    active: true,
    provider: active.provider as IapProvider,
    originalTransactionId: active.originalTransactionId,
    status: active.status,
    expiresAt: active.expiresAt ? active.expiresAt.toISOString() : null,
  };
}

/**
 * 订阅与 Pro 权益服务。
 * - 收据校验由可插拔 IapVerifier 完成（mock / Apple / Google），本服务负责幂等写入与权益同步；
 * - 同一 (provider, originalTransactionId) 幂等 upsert；换绑其他账号返回 409；
 * - Pro 权益 = 存在未过期 active 订阅；到期 / 撤销时自动降级 Free；
 * - 仅当套餐实际变化时调用 QuotaService.setPlan（更新 users.plan、quota_accounts.plan/total 并记 adjust 流水），
 *   重复校验同一收据不会重复加额度或重复写账本；
 * - 不记录、不返回收据 / purchaseToken 原文。
 */
export class SubscriptionService {
  private readonly subscriptions: SubscriptionRepository;
  private readonly users: UserRepository;
  private readonly quota: QuotaService;
  private readonly providers: IapProviderMap;
  private readonly now: () => Date;

  constructor(options: SubscriptionServiceOptions) {
    this.subscriptions = options.subscriptions;
    this.users = options.users;
    this.quota = options.quota;
    this.providers = options.providers;
    this.now = options.now ?? (() => new Date());
  }

  private providerFor(provider: IapProvider): IapVerifier {
    return this.providers[provider];
  }

  private mapProviderError(error: unknown, provider: IapProvider): never {
    if (error instanceof AppError) throw error;
    if (error instanceof IapProviderError) {
      const details = { provider, ...(error.reason ? { reason: error.reason } : {}) };
      switch (error.kind) {
        case 'invalid_receipt':
          throw new AppError(ERROR_CODES.SUBSCRIPTION_RECEIPT_INVALID, error.message, {
            statusCode: 400,
            details,
          });
        case 'product_mismatch':
          throw new AppError(ERROR_CODES.SUBSCRIPTION_PRODUCT_MISMATCH, error.message, {
            statusCode: 400,
            details,
          });
        case 'provider_unavailable':
          throw new AppError(ERROR_CODES.SUBSCRIPTION_PROVIDER_UNAVAILABLE, error.message, {
            statusCode: 502,
            actions: ['retry'],
            retryable: true,
            details,
          });
        default:
          throw new AppError(ERROR_CODES.SUBSCRIPTION_PROVIDER_ERROR, error.message, {
            statusCode: 502,
            retryable: false,
            details,
          });
      }
    }
    throw new AppError(
      ERROR_CODES.SUBSCRIPTION_PROVIDER_UNAVAILABLE,
      '应用商店收据校验服务暂时不可用，请稍后重试',
      { statusCode: 502, actions: ['retry'], retryable: true, details: { provider } },
    );
  }

  private async callVerify(provider: IapProvider, request: SubscriptionVerifyRequest): Promise<StorePurchase> {
    const verifier = this.providerFor(provider);
    const now = this.now();
    try {
      if (request.provider === 'apple') {
        return await verifier.verify({
          receipt: request.receipt,
          ...(request.productId ? { productId: request.productId } : {}),
          now,
        });
      }
      return await verifier.verify({
        purchaseToken: request.purchaseToken,
        ...(request.productId ? { productId: request.productId } : {}),
        now,
      });
    } catch (error) {
      this.mapProviderError(error, provider);
    }
  }

  private async callRestore(provider: IapProvider, request: SubscriptionRestoreRequest): Promise<StorePurchase[]> {
    const verifier = this.providerFor(provider);
    const now = this.now();
    try {
      if (request.provider === 'apple') {
        return await verifier.restore({ receipt: request.receipt, now });
      }
      return await verifier.restore({ purchaseTokens: request.purchaseTokens, now });
    } catch (error) {
      this.mapProviderError(error, provider);
    }
  }

  /** 幂等写入单笔购买；同一交易换绑账号 409；乱序旧快照不回退更晚的到期时间。 */
  private async upsertPurchase(userId: string, purchase: StorePurchase): Promise<SubscriptionRecord> {
    const now = this.now();
    const existing = await this.subscriptions.findByTransaction(
      purchase.provider,
      purchase.originalTransactionId,
    );
    if (existing && existing.userId !== userId) {
      throw new AppError(ERROR_CODES.SUBSCRIPTION_OWNERSHIP_CONFLICT, '该交易已绑定其他账号，无法重复使用', {
        statusCode: 409,
        details: { provider: purchase.provider },
      });
    }

    let status: SubscriptionStatus = purchase.status;
    if (status === 'active' && purchase.expiresAt.getTime() <= now.getTime()) status = 'expired';

    let expiresAt = purchase.expiresAt;
    if (
      existing &&
      existing.status !== 'revoked' &&
      existing.expiresAt &&
      existing.expiresAt.getTime() > expiresAt.getTime() &&
      status !== 'revoked'
    ) {
      expiresAt = existing.expiresAt;
      if (existing.status === 'active' && status === 'expired') status = 'active';
      else if (existing.status === 'pending' && status === 'expired') status = 'pending';
    }

    return this.subscriptions.upsert({
      userId,
      plan: 'pro',
      provider: purchase.provider,
      originalTransactionId: purchase.originalTransactionId,
      expiresAt,
      status,
    });
  }

  /** 过期 / 撤销清理 + 权益与额度同步；仅在套餐实际变化时写 adjust 流水。 */
  private async reconcile(userId: string): Promise<{
    subscriptions: SubscriptionSummary[];
    entitlement: SubscriptionEntitlement;
    quota: QuotaSummary;
  }> {
    const now = this.now();
    const records = await this.subscriptions.listByUser(userId);
    const normalized: SubscriptionRecord[] = [];
    for (const record of records) {
      const expired =
        record.status === 'active' &&
        (!record.expiresAt || record.expiresAt.getTime() <= now.getTime());
      if (expired) {
        const updated = await this.subscriptions.updateStatus(
          record.provider,
          record.originalTransactionId,
          'expired',
        );
        normalized.push(updated ?? { ...record, status: 'expired' });
      } else {
        normalized.push(record);
      }
    }

    const active = normalized
      .filter(
        (record) =>
          record.status === 'active' &&
          record.expiresAt !== null &&
          record.expiresAt.getTime() > now.getTime(),
      )
      .sort((a, b) => (b.expiresAt?.getTime() ?? 0) - (a.expiresAt?.getTime() ?? 0))[0];
    const desiredPlan: PlanId = active ? 'pro' : 'free';

    const [user, quotaBefore] = await Promise.all([
      this.users.findById(userId),
      this.quota.getSummary(userId),
    ]);
    let quota = quotaBefore;
    if (!user || user.plan !== desiredPlan || quotaBefore.plan !== desiredPlan) {
      quota = await this.quota.setPlan(userId, desiredPlan);
    }

    return {
      subscriptions: normalized.map(toSummary),
      entitlement: buildEntitlement(active, desiredPlan),
      quota,
    };
  }

  /** 校验收据并更新订阅 / Pro 权益 / 额度；幂等。 */
  async verify(userId: string, request: SubscriptionVerifyRequest): Promise<SubscriptionVerifyResponse> {
    const purchase = await this.callVerify(request.provider, request);
    const record = await this.upsertPurchase(userId, purchase);
    const reconciled = await this.reconcile(userId);
    return {
      ok: true,
      subscription: toSummary(record),
      entitlement: reconciled.entitlement,
      quota: reconciled.quota,
    };
  }

  /** 恢复购买：校验商店返回的全部历史购买，写回有效权益并返回当前订阅列表。 */
  async restore(userId: string, request: SubscriptionRestoreRequest): Promise<SubscriptionRestoreResponse> {
    const purchases = await this.callRestore(request.provider, request);
    // 先做归属冲突预检，避免部分写入后才失败
    for (const purchase of purchases) {
      const existing = await this.subscriptions.findByTransaction(
        purchase.provider,
        purchase.originalTransactionId,
      );
      if (existing && existing.userId !== userId) {
        throw new AppError(ERROR_CODES.SUBSCRIPTION_OWNERSHIP_CONFLICT, '该交易已绑定其他账号，无法重复使用', {
          statusCode: 409,
          details: { provider: purchase.provider },
        });
      }
    }
    for (const purchase of purchases) {
      await this.upsertPurchase(userId, purchase);
    }
    const reconciled = await this.reconcile(userId);
    return {
      ok: true,
      restored: purchases.length,
      subscriptions: reconciled.subscriptions,
      entitlement: reconciled.entitlement,
      quota: reconciled.quota,
    };
  }

  /** 查询当前订阅状态（会先处理到期降级）。 */
  async getStatus(userId: string): Promise<SubscriptionStatusResponse> {
    const reconciled = await this.reconcile(userId);
    return {
      ok: true,
      entitlement: reconciled.entitlement,
      subscriptions: reconciled.subscriptions,
      quota: reconciled.quota,
    };
  }

  /** 供额度 / 对话等读取前触发到期权益同步（无订阅变化时不写账本）。 */
  async syncEntitlement(userId: string): Promise<SubscriptionEntitlement> {
    const reconciled = await this.reconcile(userId);
    return reconciled.entitlement;
  }
}
