import type { FetchLike } from '@yai/shared';
import type { SubscriptionStatus } from '@yai/shared';
import {
  IapProviderError,
  latestPurchase,
  normalizePurchaseStatus,
  selectAllowedProduct,
  type IapVerifier,
  type RestoreStorePurchasesInput,
  type StorePurchase,
  type VerifyStorePurchaseInput,
} from './iap-provider';

export interface GoogleIapVerifierOptions {
  /** Android Publisher API 根地址（默认 https://androidpublisher.googleapis.com） */
  baseUrl: string;
  /** OAuth2 access token（需具备 androidpublisher 订阅读取权限） */
  accessToken: string;
  packageName: string;
  productIds: string[];
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

interface GoogleLineItem {
  productId?: unknown;
  expiryTime?: unknown;
}

interface GoogleSubscriptionV2 {
  subscriptionState?: unknown;
  lineItems?: unknown;
  linkedPurchaseToken?: unknown;
  latestOrderId?: unknown;
}

interface ParsedLineItem {
  productId: string;
  expiresAt: Date;
}

function mapSubscriptionState(state: unknown, expiresAt: Date, now: Date): SubscriptionStatus {
  if (typeof state !== 'string') {
    throw new IapProviderError('provider_error', '应用商店返回了无法识别的订阅状态', {
      retryable: false,
      reason: 'unknown_state',
    });
  }
  switch (state) {
    case 'SUBSCRIPTION_STATE_ACTIVE':
    case 'SUBSCRIPTION_STATE_CANCELED':
    case 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD':
      return normalizePurchaseStatus({ status: 'active', expiresAt, now });
    case 'SUBSCRIPTION_STATE_PENDING':
    case 'SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED':
      return 'pending';
    case 'SUBSCRIPTION_STATE_EXPIRED':
    case 'SUBSCRIPTION_STATE_ON_HOLD':
    case 'SUBSCRIPTION_STATE_PAUSED':
      return 'expired';
    default:
      throw new IapProviderError('provider_error', '应用商店返回了无法识别的订阅状态', {
        retryable: false,
        reason: `unknown_state_${state.toLowerCase()}`,
      });
  }
}

function parseLineItems(body: GoogleSubscriptionV2): ParsedLineItem[] {
  const items = Array.isArray(body.lineItems) ? body.lineItems : [];
  const parsed: ParsedLineItem[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as GoogleLineItem;
    const productId = typeof item.productId === 'string' ? item.productId.trim() : '';
    if (!productId || typeof item.expiryTime !== 'string') continue;
    const expiresAt = new Date(item.expiryTime);
    if (Number.isNaN(expiresAt.getTime())) continue;
    parsed.push({ productId, expiresAt });
  }
  return parsed;
}

/**
 * Google Play Developer API 订阅校验（purchases.subscriptionsv2）。
 * 说明：真实环境需服务账号 OAuth2 access token（当前由环境变量注入，生产建议接入令牌自动刷新）；
 * 协议、错误映射与幂等由本地 HTTP 替身验证，真实 Play 沙箱待凭据到位后联调。
 */
export class GoogleIapVerifier implements IapVerifier {
  private readonly baseUrl: string;
  private readonly accessToken: string;
  private readonly packageName: string;
  private readonly productIds: string[];
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchLike;

  constructor(options: GoogleIapVerifierOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.accessToken = options.accessToken;
    this.packageName = options.packageName;
    this.productIds = options.productIds;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.fetchImpl = options.fetchImpl ?? (fetch as unknown as FetchLike);
  }

  private async fetchPurchase(
    purchaseToken: string,
    now: Date,
    requestedProductId?: string,
  ): Promise<StorePurchase[]> {
    if (!purchaseToken.trim()) {
      throw new IapProviderError('invalid_receipt', '缺少购买令牌', { reason: 'missing' });
    }
    const url = `${this.baseUrl}/androidpublisher/v3/applications/${encodeURIComponent(
      this.packageName,
    )}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'GET',
        headers: { authorization: `Bearer ${this.accessToken}`, accept: 'application/json' },
        redirect: 'error',
        signal: controller.signal,
      });
    } catch (error) {
      throw new IapProviderError('provider_unavailable', '应用商店收据校验服务暂时不可用，请稍后重试', {
        retryable: true,
        reason: 'network',
        cause: error,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) {
      await response.text().catch(() => undefined);
      if (response.status === 408 || response.status === 429 || response.status >= 500) {
        throw new IapProviderError('provider_unavailable', '应用商店收据校验服务暂时不可用，请稍后重试', {
          retryable: true,
          reason: `http_${response.status}`,
        });
      }
      if (response.status === 400 || response.status === 404 || response.status === 410) {
        throw new IapProviderError('invalid_receipt', '购买令牌无效或已失效', {
          reason: `http_${response.status}`,
        });
      }
      throw new IapProviderError('provider_error', '应用商店收据校验失败', {
        retryable: false,
        reason: `http_${response.status}`,
      });
    }
    let body: GoogleSubscriptionV2;
    try {
      const parsed = (await response.json()) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('invalid body');
      }
      body = parsed as GoogleSubscriptionV2;
    } catch (error) {
      throw new IapProviderError('provider_error', '应用商店返回了无法解析的响应', {
        retryable: false,
        reason: 'invalid_response',
        cause: error,
      });
    }
    const items = parseLineItems(body);
    if (items.length === 0) {
      throw new IapProviderError('invalid_receipt', '购买令牌中未找到订阅商品', {
        reason: 'no_line_items',
      });
    }
    const allowed = selectAllowedProduct(items, this.productIds, requestedProductId);
    const chosen = latestPurchase(allowed);
    const state = mapSubscriptionState(body.subscriptionState, chosen.expiresAt, now);
    const originalTransactionId =
      typeof body.linkedPurchaseToken === 'string' && body.linkedPurchaseToken.trim()
        ? body.linkedPurchaseToken.trim()
        : purchaseToken;
    const transactionId =
      typeof body.latestOrderId === 'string' && body.latestOrderId.trim() ? body.latestOrderId.trim() : null;
    return [
      {
        provider: 'google',
        productId: chosen.productId,
        originalTransactionId,
        transactionId,
        expiresAt: chosen.expiresAt,
        status: state,
        environment: 'production',
      },
    ];
  }

  async verify(input: VerifyStorePurchaseInput): Promise<StorePurchase> {
    const purchases = await this.fetchPurchase(input.purchaseToken ?? '', input.now, input.productId);
    const purchase = purchases[0];
    if (!purchase) {
      throw new IapProviderError('invalid_receipt', '购买令牌无效或已失效', { reason: 'missing' });
    }
    return purchase;
  }

  async restore(input: RestoreStorePurchasesInput): Promise<StorePurchase[]> {
    const tokens = input.purchaseTokens ?? [];
    if (tokens.length === 0) {
      throw new IapProviderError('invalid_receipt', '缺少购买令牌', { reason: 'missing' });
    }
    const collected: StorePurchase[] = [];
    for (const token of tokens) {
      const purchases = await this.fetchPurchase(token, input.now);
      collected.push(...purchases);
    }
    const byOriginal = new Map<string, StorePurchase>();
    for (const purchase of collected) {
      const existing = byOriginal.get(purchase.originalTransactionId);
      if (!existing || purchase.expiresAt.getTime() > existing.expiresAt.getTime()) {
        byOriginal.set(purchase.originalTransactionId, purchase);
      }
    }
    return [...byOriginal.values()];
  }
}
