import { z } from 'zod';
import { PlanIdSchema, type PlanId, type QuotaSummary } from './chat';

/**
 * 订阅与 IAP 契约（Phase 2 第 5 项）。
 * - 只支持 Pro 订阅（月付 / 年付商品），由服务端校验 Apple / Google 收据并只更新权益与额度账本。
 * - 请求体使用 strictObject：任何 apiKey 等额外字段直接 400。
 * - 收据 / purchaseToken 只进入请求体，不写入日志、响应或错误详情。
 */

export const IAP_PROVIDERS = ['apple', 'google'] as const;
export const IapProviderSchema = z.enum(IAP_PROVIDERS);
export type IapProvider = z.infer<typeof IapProviderSchema>;

/** 默认 Pro 商品标识（商品配置最终由应用商店 / 商业化确认）。 */
export const PRO_PRODUCT_IDS = {
  monthly: 'yai.pro.monthly',
  yearly: 'yai.pro.yearly',
} as const;
export const DEFAULT_PRO_PRODUCT_IDS: readonly string[] = [
  PRO_PRODUCT_IDS.monthly,
  PRO_PRODUCT_IDS.yearly,
];

export const SubscriptionStatusSchema = z.enum(['active', 'expired', 'revoked', 'pending']);
export type SubscriptionStatus = z.infer<typeof SubscriptionStatusSchema>;

export const SubscriptionVerifyRequestSchema = z.discriminatedUnion('provider', [
  z.strictObject({
    provider: z.literal('apple'),
    /** App Store 收据 base64（verifyReceipt 协议） */
    receipt: z.string().trim().min(1).max(1_000_000),
    /** 客户端期望购买的商品；提供时必须与收据中的商品一致 */
    productId: z.string().min(1).max(128).optional(),
  }),
  z.strictObject({
    provider: z.literal('google'),
    /** Google Play Billing purchaseToken */
    purchaseToken: z.string().trim().min(1).max(4096),
    productId: z.string().min(1).max(128).optional(),
  }),
]);
export type SubscriptionVerifyRequest = z.infer<typeof SubscriptionVerifyRequestSchema>;

export const SubscriptionRestoreRequestSchema = z.discriminatedUnion('provider', [
  z.strictObject({
    provider: z.literal('apple'),
    /** 当前 App Store 收据（包含历史订阅交易） */
    receipt: z.string().trim().min(1).max(1_000_000),
  }),
  z.strictObject({
    provider: z.literal('google'),
    /** 设备上查询到的订阅 purchaseToken 列表 */
    purchaseTokens: z.array(z.string().trim().min(1).max(4096)).min(1).max(20),
  }),
]);
export type SubscriptionRestoreRequest = z.infer<typeof SubscriptionRestoreRequestSchema>;

export interface SubscriptionSummary {
  provider: IapProvider;
  originalTransactionId: string;
  plan: PlanId;
  status: SubscriptionStatus;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionEntitlement {
  plan: PlanId;
  active: boolean;
  provider: IapProvider | null;
  originalTransactionId: string | null;
  status: SubscriptionStatus | null;
  expiresAt: string | null;
}

export interface SubscriptionVerifyResponse {
  ok: true;
  subscription: SubscriptionSummary;
  entitlement: SubscriptionEntitlement;
  quota: QuotaSummary;
}

export interface SubscriptionRestoreResponse {
  ok: true;
  /** 本次恢复请求中成功校验并写入的购买条数 */
  restored: number;
  subscriptions: SubscriptionSummary[];
  entitlement: SubscriptionEntitlement;
  quota: QuotaSummary;
}

export interface SubscriptionStatusResponse {
  ok: true;
  entitlement: SubscriptionEntitlement;
  subscriptions: SubscriptionSummary[];
  quota: QuotaSummary;
}

/** 订阅权益结构（客户端解析校验用）。 */
export const SubscriptionEntitlementSchema = z.strictObject({
  plan: PlanIdSchema,
  active: z.boolean(),
  provider: IapProviderSchema.nullable(),
  originalTransactionId: z.string().nullable(),
  status: SubscriptionStatusSchema.nullable(),
  expiresAt: z.string().nullable(),
});

/**
 * Mock IAP 收据编码（仅 IAP_MODE=mock 时服务端接受；真实商店不接受该前缀）。
 * 格式：`mock_iap:<encodeURIComponent(JSON)>`，避免依赖 Buffer / btoa，三端通用。
 */
export const MOCK_IAP_PREFIX = 'mock_iap:';

export interface MockIapPurchasePayload {
  productId: string;
  originalTransactionId: string;
  transactionId?: string;
  /** 绝对过期时间（ISO 8601）；与 expiresInSeconds 二选一，默认按验证时刻 +30 天。 */
  expiresAt?: string;
  /** 相对验证时刻的过期秒数（测试 / 本地 mock 用，便于时钟注入）。 */
  expiresInSeconds?: number;
  status?: SubscriptionStatus;
}

export type MockIapReceiptPayload =
  | MockIapPurchasePayload
  | {
      purchases: MockIapPurchasePayload[];
    };

export function encodeMockIapReceipt(payload: MockIapReceiptPayload): string {
  return `${MOCK_IAP_PREFIX}${encodeURIComponent(JSON.stringify(payload))}`;
}

export function decodeMockIapReceipt(value: string): unknown | null {
  if (!value.startsWith(MOCK_IAP_PREFIX)) return null;
  try {
    const raw = decodeURIComponent(value.slice(MOCK_IAP_PREFIX.length));
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}
