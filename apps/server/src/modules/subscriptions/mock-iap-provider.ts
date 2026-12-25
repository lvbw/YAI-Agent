import {
  decodeMockIapReceipt,
  type IapProvider,
  type MockIapPurchasePayload,
} from '@yai/shared';
import {
  IapProviderError,
  isValidSubscriptionStatus,
  latestPurchase,
  normalizePurchaseStatus,
  selectAllowedProduct,
  type IapVerifier,
  type RestoreStorePurchasesInput,
  type StorePurchase,
  type VerifyStorePurchaseInput,
} from './iap-provider';

const DEFAULT_DURATION_SECONDS = 30 * 24 * 60 * 60;

export interface MockIapVerifierOptions {
  provider: IapProvider;
  productIds: string[];
}

function parsePayloads(raw: unknown): MockIapPurchasePayload[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new IapProviderError('invalid_receipt', '模拟收据格式不正确', { reason: 'malformed' });
  }
  const record = raw as Record<string, unknown>;
  const list = Array.isArray(record.purchases) ? record.purchases : [record];
  if (list.length === 0) {
    throw new IapProviderError('invalid_receipt', '模拟收据不含任何购买记录', { reason: 'empty' });
  }
  return list as MockIapPurchasePayload[];
}

function toStorePurchase(
  payload: MockIapPurchasePayload,
  provider: IapProvider,
  now: Date,
): StorePurchase {
  if (!payload || typeof payload !== 'object') {
    throw new IapProviderError('invalid_receipt', '模拟收据格式不正确', { reason: 'malformed' });
  }
  const productId = typeof payload.productId === 'string' ? payload.productId.trim() : '';
  const originalTransactionId =
    typeof payload.originalTransactionId === 'string' ? payload.originalTransactionId.trim() : '';
  if (!productId || !originalTransactionId) {
    throw new IapProviderError('invalid_receipt', '模拟收据缺少商品或交易标识', { reason: 'malformed' });
  }
  let expiresAt: Date;
  if (typeof payload.expiresInSeconds === 'number' && Number.isFinite(payload.expiresInSeconds)) {
    expiresAt = new Date(now.getTime() + Math.trunc(payload.expiresInSeconds) * 1000);
  } else if (typeof payload.expiresAt === 'string' && payload.expiresAt.trim()) {
    expiresAt = new Date(payload.expiresAt);
  } else {
    expiresAt = new Date(now.getTime() + DEFAULT_DURATION_SECONDS * 1000);
  }
  if (Number.isNaN(expiresAt.getTime())) {
    throw new IapProviderError('invalid_receipt', '模拟收据过期时间不合法', { reason: 'malformed' });
  }
  const status = payload.status === undefined ? 'active' : payload.status;
  if (!isValidSubscriptionStatus(status)) {
    throw new IapProviderError('invalid_receipt', '模拟收据状态不合法', { reason: 'malformed' });
  }
  return {
    provider,
    productId,
    originalTransactionId,
    transactionId:
      typeof payload.transactionId === 'string' && payload.transactionId.trim()
        ? payload.transactionId.trim()
        : null,
    expiresAt,
    status: normalizePurchaseStatus({ status, expiresAt, now }),
    environment: 'mock',
  };
}

/**
 * 本地模拟商店：收据 / purchaseToken 使用 `mock_iap:<encodeURIComponent(JSON)>` 编码。
 * 仅在 IAP_MODE=mock 下启用；可模拟 active / expired / revoked / pending 与多笔购买（恢复购买）。
 */
export class MockIapVerifier implements IapVerifier {
  private readonly provider: IapProvider;
  private readonly productIds: string[];

  constructor(options: MockIapVerifierOptions) {
    this.provider = options.provider;
    this.productIds = options.productIds;
  }

  private parseToken(raw: string | undefined, field: 'receipt' | 'purchaseToken', now: Date): StorePurchase[] {
    if (!raw || !raw.trim()) {
      throw new IapProviderError('invalid_receipt', `缺少${field === 'receipt' ? '收据' : '购买令牌'}`, {
        reason: 'missing',
      });
    }
    const decoded = decodeMockIapReceipt(raw);
    if (decoded === null) {
      throw new IapProviderError('invalid_receipt', '模拟收据无效（仅 IAP_MODE=mock 接受 mock_iap 凭据）', {
        reason: 'malformed',
      });
    }
    return parsePayloads(decoded).map((payload) => toStorePurchase(payload, this.provider, now));
  }

  async verify(input: VerifyStorePurchaseInput): Promise<StorePurchase> {
    const raw =
      this.provider === 'apple' ? input.receipt : input.purchaseToken;
    const purchases = this.parseToken(raw, this.provider === 'apple' ? 'receipt' : 'purchaseToken', input.now);
    const selected = selectAllowedProduct(purchases, this.productIds, input.productId);
    return latestPurchase(selected);
  }

  async restore(input: RestoreStorePurchasesInput): Promise<StorePurchase[]> {
    const collected: StorePurchase[] = [];
    if (this.provider === 'apple') {
      collected.push(...this.parseToken(input.receipt, 'receipt', input.now));
    } else {
      const tokens = input.purchaseTokens ?? [];
      if (tokens.length === 0) {
        throw new IapProviderError('invalid_receipt', '缺少购买令牌', { reason: 'missing' });
      }
      for (const token of tokens) {
        collected.push(...this.parseToken(token, 'purchaseToken', input.now));
      }
    }
    const selected = selectAllowedProduct(collected, this.productIds);
    // 同一 originalTransactionId 仅保留最新一笔，避免历史续订记录重复写入
    const byOriginal = new Map<string, StorePurchase>();
    for (const purchase of selected) {
      const existing = byOriginal.get(purchase.originalTransactionId);
      if (!existing || purchase.expiresAt.getTime() > existing.expiresAt.getTime()) {
        byOriginal.set(purchase.originalTransactionId, purchase);
      }
    }
    return [...byOriginal.values()];
  }
}
