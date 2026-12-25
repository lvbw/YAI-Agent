import { PRO_PRODUCT_IDS, type MockIapPurchasePayload, type SubscriptionEntitlement } from '@yai/shared';

/** 月付 30 天 / 年付 365 天的本地模拟购买有效期。 */
export function mockPurchaseDurationSeconds(productId: string): number {
  return productId === PRO_PRODUCT_IDS.yearly ? 365 * 24 * 60 * 60 : 30 * 24 * 60 * 60;
}

export function iapProductLabel(productId: string): string {
  if (productId === PRO_PRODUCT_IDS.monthly) return 'Pro 月付';
  if (productId === PRO_PRODUCT_IDS.yearly) return 'Pro 年付';
  return productId;
}

export function buildMockPurchasePayload(input: {
  productId: string;
  originalTransactionId: string;
  transactionId?: string;
  now?: number;
}): MockIapPurchasePayload {
  const now = input.now ?? Date.now();
  return {
    productId: input.productId,
    originalTransactionId: input.originalTransactionId,
    transactionId: input.transactionId ?? `${input.originalTransactionId}-tx`,
    expiresAt: new Date(now + mockPurchaseDurationSeconds(input.productId) * 1000).toISOString(),
    status: 'active',
  };
}

export function entitlementExpiryText(entitlement: SubscriptionEntitlement | null): string {
  if (!entitlement?.active || !entitlement.expiresAt) return '';
  const date = new Date(entitlement.expiresAt);
  if (Number.isNaN(date.getTime())) return '';
  return `有效期至 ${date.toLocaleDateString('zh-CN')}`;
}

/** 解析本地模拟商店持久化记录（只接受白名单字段；非敏感购买元数据）。 */
export function parseMockPurchases(raw: string | null | undefined): MockIapPurchasePayload[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const purchases: MockIapPurchasePayload[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (typeof record.productId !== 'string' || !record.productId) continue;
    if (typeof record.originalTransactionId !== 'string' || !record.originalTransactionId) continue;
    if (typeof record.expiresAt !== 'string' || !record.expiresAt) continue;
    purchases.push({
      productId: record.productId,
      originalTransactionId: record.originalTransactionId,
      ...(typeof record.transactionId === 'string' ? { transactionId: record.transactionId } : {}),
      expiresAt: record.expiresAt,
      status:
        record.status === 'expired' || record.status === 'revoked' || record.status === 'pending'
          ? record.status
          : 'active',
    });
  }
  return purchases;
}
