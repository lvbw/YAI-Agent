import type { FetchLike } from '@yai/shared';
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

export interface AppleIapVerifierOptions {
  /** 生产 verifyReceipt 根地址（默认 https://buy.itunes.apple.com） */
  baseUrl: string;
  /** 沙箱 verifyReceipt 根地址（默认 https://sandbox.itunes.apple.com） */
  sandboxBaseUrl: string;
  sharedSecret: string;
  bundleId?: string;
  productIds: string[];
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

interface AppleReceiptItem {
  product_id?: unknown;
  original_transaction_id?: unknown;
  transaction_id?: unknown;
  expires_date_ms?: unknown;
  cancellation_date_ms?: unknown;
}

interface AppleVerifyBody {
  status?: unknown;
  environment?: unknown;
  bundle_id?: unknown;
  latest_receipt_info?: unknown;
  receipt?: { bundle_id?: unknown; in_app?: unknown };
}

interface ParsedItem {
  productId: string;
  originalTransactionId: string;
  transactionId: string | null;
  expiresAt: Date;
  revoked: boolean;
}

function toEpochMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function parseItems(body: AppleVerifyBody): ParsedItem[] {
  const candidates = Array.isArray(body.latest_receipt_info)
    ? body.latest_receipt_info
    : Array.isArray(body.receipt?.in_app)
      ? body.receipt.in_app
      : [];
  const parsed: ParsedItem[] = [];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue;
    const item = candidate as AppleReceiptItem;
    const productId = typeof item.product_id === 'string' ? item.product_id.trim() : '';
    const originalTransactionId =
      typeof item.original_transaction_id === 'string' ? item.original_transaction_id.trim() : '';
    const expiresMs = toEpochMs(item.expires_date_ms);
    if (!productId || !originalTransactionId || expiresMs === null) continue;
    parsed.push({
      productId,
      originalTransactionId,
      transactionId: typeof item.transaction_id === 'string' ? item.transaction_id : null,
      expiresAt: new Date(expiresMs),
      revoked: toEpochMs(item.cancellation_date_ms) !== null,
    });
  }
  return parsed;
}

/**
 * Apple App Store 收据校验（verifyReceipt 协议）。
 * 说明：verifyReceipt 已进入 Apple 维护期，正式上线前建议迁移到 App Store Server API + JWS 验签；
 * 当前实现与本地 HTTP 替身验证状态码映射、沙箱回退、错误映射与幂等；真实商店 / 沙箱凭据到位后联调。
 */
export class AppleIapVerifier implements IapVerifier {
  private readonly baseUrl: string;
  private readonly sandboxBaseUrl: string;
  private readonly sharedSecret: string;
  private readonly bundleId: string;
  private readonly productIds: string[];
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchLike;

  constructor(options: AppleIapVerifierOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.sandboxBaseUrl = options.sandboxBaseUrl.replace(/\/+$/, '');
    this.sharedSecret = options.sharedSecret;
    this.bundleId = options.bundleId?.trim() ?? '';
    this.productIds = options.productIds;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.fetchImpl = options.fetchImpl ?? (fetch as unknown as FetchLike);
  }

  private async postVerify(
    receipt: string,
    baseUrl: string,
  ): Promise<{ body: AppleVerifyBody; environment: 'production' | 'sandbox' }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(`${baseUrl}/verifyReceipt`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          'receipt-data': receipt,
          password: this.sharedSecret,
          'exclude-old-transactions': true,
        }),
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
      throw new IapProviderError('provider_error', '应用商店收据校验失败', {
        retryable: false,
        reason: `http_${response.status}`,
      });
    }
    let body: AppleVerifyBody;
    try {
      const parsed = (await response.json()) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('invalid body');
      }
      body = parsed as AppleVerifyBody;
    } catch (error) {
      throw new IapProviderError('provider_error', '应用商店返回了无法解析的响应', {
        retryable: false,
        reason: 'invalid_response',
        cause: error,
      });
    }
    return {
      body,
      environment: baseUrl === this.sandboxBaseUrl ? 'sandbox' : 'production',
    };
  }

  private async fetchReceipt(receipt: string): Promise<{
    body: AppleVerifyBody;
    status: number;
    environment: 'production' | 'sandbox';
  }> {
    let result = await this.postVerify(receipt, this.baseUrl);
    let status = typeof result.body.status === 'number' ? result.body.status : -1;
    // 21007：沙箱收据发到了生产端点 → 回退沙箱再校验
    if (status === 21007 && this.sandboxBaseUrl !== this.baseUrl) {
      result = await this.postVerify(receipt, this.sandboxBaseUrl);
      status = typeof result.body.status === 'number' ? result.body.status : -1;
    }
    return { ...result, status };
  }

  private toPurchases(
    body: AppleVerifyBody,
    status: number,
    environment: 'production' | 'sandbox',
    now: Date,
    requestedProductId?: string,
  ): StorePurchase[] {
    const bodyBundle = typeof body.bundle_id === 'string'
      ? body.bundle_id
      : typeof body.receipt?.bundle_id === 'string'
        ? body.receipt.bundle_id
        : '';
    if (this.bundleId && bodyBundle && bodyBundle !== this.bundleId) {
      throw new IapProviderError('invalid_receipt', '收据不属于当前应用', { reason: 'bundle_mismatch' });
    }
    const items = parseItems(body);
    if (items.length === 0) {
      throw new IapProviderError('invalid_receipt', '收据中未找到订阅交易', { reason: 'no_transactions' });
    }
    const allowed = selectAllowedProduct(items, this.productIds, requestedProductId);
    // 同一订阅链只保留最新一笔；再按 originalTransactionId 去重
    const byOriginal = new Map<string, ParsedItem>();
    for (const item of allowed) {
      const existing = byOriginal.get(item.originalTransactionId);
      if (!existing || item.expiresAt.getTime() > existing.expiresAt.getTime()) {
        byOriginal.set(item.originalTransactionId, item);
      }
    }
    return [...byOriginal.values()].map((item) => {
      const baseStatus = item.revoked ? 'revoked' : status === 21006 ? 'expired' : 'active';
      return {
        provider: 'apple' as const,
        productId: item.productId,
        originalTransactionId: item.originalTransactionId,
        transactionId: item.transactionId,
        expiresAt: item.expiresAt,
        status: normalizePurchaseStatus({ status: baseStatus, expiresAt: item.expiresAt, now }),
        environment,
      };
    });
  }

  private mapStatusError(status: number): never {
    if (status === 21002 || status === 21003 || status === 21004 || status === 21010) {
      throw new IapProviderError('invalid_receipt', '收据无效或已失效', { reason: `apple_status_${status}` });
    }
    if (status === 21005 || (status >= 21100 && status <= 21199)) {
      throw new IapProviderError('provider_unavailable', '应用商店收据校验服务暂时不可用，请稍后重试', {
        retryable: true,
        reason: `apple_status_${status}`,
      });
    }
    if (status === 21007 || status === 21008) {
      throw new IapProviderError('invalid_receipt', '收据环境与校验端点不匹配', {
        reason: `apple_status_${status}`,
      });
    }
    throw new IapProviderError('provider_error', '应用商店收据校验失败', {
      retryable: false,
      reason: `apple_status_${status}`,
    });
  }

  async verify(input: VerifyStorePurchaseInput): Promise<StorePurchase> {
    if (!input.receipt || !input.receipt.trim()) {
      throw new IapProviderError('invalid_receipt', '缺少收据', { reason: 'missing' });
    }
    const result = await this.fetchReceipt(input.receipt);
    if (result.status !== 0 && result.status !== 21006) {
      this.mapStatusError(result.status);
    }
    const purchases = this.toPurchases(
      result.body,
      result.status,
      result.environment,
      input.now,
      input.productId,
    );
    return latestPurchase(purchases);
  }

  async restore(input: RestoreStorePurchasesInput): Promise<StorePurchase[]> {
    if (!input.receipt || !input.receipt.trim()) {
      throw new IapProviderError('invalid_receipt', '缺少收据', { reason: 'missing' });
    }
    const result = await this.fetchReceipt(input.receipt);
    if (result.status !== 0 && result.status !== 21006) {
      this.mapStatusError(result.status);
    }
    return this.toPurchases(result.body, result.status, result.environment, input.now);
  }
}
