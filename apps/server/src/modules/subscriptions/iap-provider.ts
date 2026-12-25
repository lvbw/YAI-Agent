import type { IapProvider, SubscriptionStatus } from '@yai/shared';

/**
 * IAP 收据校验 provider 抽象。
 * - mock：本地模拟商店，用于无真实凭据时验证协议、幂等与错误映射；
 * - apple：App Store verifyReceipt 协议；
 * - google：Google Play Developer API subscriptionsv2 协议。
 * 真实商店响应只在本层解析，收据 / purchaseToken 不写日志、不进错误信息。
 */

export interface StorePurchase {
  provider: IapProvider;
  productId: string;
  originalTransactionId: string;
  transactionId: string | null;
  expiresAt: Date;
  status: SubscriptionStatus;
  environment: 'mock' | 'sandbox' | 'production';
}

export interface VerifyStorePurchaseInput {
  /** Apple：App Store 收据 base64；Google：不使用该字段 */
  receipt?: string;
  /** Google：purchaseToken；Apple：不使用该字段 */
  purchaseToken?: string;
  /** 客户端期望商品 ID；提供时必须与商店返回商品一致 */
  productId?: string;
  now: Date;
}

export interface RestoreStorePurchasesInput {
  receipt?: string;
  purchaseTokens?: string[];
  now: Date;
}

export interface IapVerifier {
  verify(input: VerifyStorePurchaseInput): Promise<StorePurchase>;
  restore(input: RestoreStorePurchasesInput): Promise<StorePurchase[]>;
}

export type IapProviderMap = Record<IapProvider, IapVerifier>;

export type IapProviderErrorKind =
  | 'invalid_receipt'
  | 'product_mismatch'
  | 'provider_unavailable'
  | 'provider_error';

export class IapProviderError extends Error {
  readonly kind: IapProviderErrorKind;
  readonly retryable: boolean;
  readonly reason: string | undefined;

  constructor(
    kind: IapProviderErrorKind,
    message: string,
    options: { retryable?: boolean; reason?: string; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = 'IapProviderError';
    this.kind = kind;
    this.retryable = options.retryable ?? kind === 'provider_unavailable';
    this.reason = options.reason;
  }
}

export function normalizePurchaseStatus(input: {
  status: SubscriptionStatus;
  expiresAt: Date;
  now: Date;
}): SubscriptionStatus {
  if (input.status === 'active' && input.expiresAt.getTime() <= input.now.getTime()) return 'expired';
  return input.status;
}

export function isValidSubscriptionStatus(value: unknown): value is SubscriptionStatus {
  return value === 'active' || value === 'expired' || value === 'revoked' || value === 'pending';
}

/** 过滤出允许的商品并校验客户端期望商品；无匹配或商品不一致统一抛出 product_mismatch。 */
export function selectAllowedProduct<T extends { productId: string }>(
  items: T[],
  allowedProductIds: string[],
  requestedProductId?: string,
): T[] {
  const allowed = new Set(allowedProductIds);
  const filtered = items.filter(
    (item) => allowed.has(item.productId) && (!requestedProductId || item.productId === requestedProductId),
  );
  if (filtered.length === 0) {
    throw new IapProviderError('product_mismatch', '收据商品与 Pro 订阅商品不匹配', {
      reason: 'product_mismatch',
    });
  }
  return filtered;
}

export function latestPurchase<T extends { expiresAt: Date }>(items: T[]): T {
  return items.reduce((best, current) =>
    current.expiresAt.getTime() > best.expiresAt.getTime() ? current : best,
  );
}
