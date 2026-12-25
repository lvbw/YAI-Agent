import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {
  DEFAULT_PRO_PRODUCT_IDS,
  PRO_PRODUCT_IDS,
  encodeMockIapReceipt,
  type IapProvider,
  type MockIapPurchasePayload,
  type SubscriptionRestoreRequest,
  type SubscriptionVerifyRequest,
} from '@yai/shared';
import { IAP_MODE } from '../config/iap';
import { buildMockPurchasePayload, parseMockPurchases } from '../core/iap';

/**
 * 移动端 IAP 抽象：
 * - mock：本地生成 mock_iap 凭据，交给服务端 mock provider 校验（协议 / 幂等 / 错误映射可在无商店环境验证）；
 * - live：真实应用内购买需在真机接入应用商店 SDK（expo-iap / StoreKit / Play Billing）并配置商品，
 *   当前构建未打包商店 SDK，因此显式报错而不是伪造购买。
 */
export interface IapClient {
  readonly mode: 'mock' | 'live';
  purchase(productId: string): Promise<SubscriptionVerifyRequest>;
  restore(): Promise<SubscriptionRestoreRequest | null>;
}

const MOCK_PURCHASE_KEY = 'yai.iap.mock.purchases.v1';

function mockProvider(): IapProvider {
  return Platform.OS === 'ios' ? 'apple' : 'google';
}

function newMockTransactionId(): string {
  const random = Math.random().toString(36).slice(2, 10);
  return `mock_${Date.now().toString(36)}_${random}`;
}

async function loadMockPurchases(): Promise<MockIapPurchasePayload[]> {
  try {
    return parseMockPurchases(await SecureStore.getItemAsync(MOCK_PURCHASE_KEY));
  } catch {
    return [];
  }
}

async function saveMockPurchases(purchases: MockIapPurchasePayload[]): Promise<void> {
  await SecureStore.setItemAsync(MOCK_PURCHASE_KEY, JSON.stringify(purchases.slice(-10)), {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

const mockIapClient: IapClient = {
  mode: 'mock',
  async purchase(productId: string): Promise<SubscriptionVerifyRequest> {
    if (!DEFAULT_PRO_PRODUCT_IDS.includes(productId)) {
      throw new Error('未知的 Pro 商品');
    }
    const provider = mockProvider();
    const existing = await loadMockPurchases();
    const payload = buildMockPurchasePayload({
      productId,
      originalTransactionId: newMockTransactionId(),
    });
    // 同一商品重复购买时以最新一笔为准；历史商品保留，便于恢复购买演示
    const next = [...existing.filter((item) => item.productId !== productId), payload];
    await saveMockPurchases(next);
    if (provider === 'apple') {
      return {
        provider: 'apple',
        receipt: encodeMockIapReceipt({ purchases: [payload] }),
        productId,
      };
    }
    return {
      provider: 'google',
      purchaseToken: encodeMockIapReceipt(payload),
      productId,
    };
  },
  async restore(): Promise<SubscriptionRestoreRequest | null> {
    const purchases = await loadMockPurchases();
    if (purchases.length === 0) return null;
    const provider = mockProvider();
    if (provider === 'apple') {
      return {
        provider: 'apple',
        receipt: encodeMockIapReceipt({ purchases }),
      };
    }
    return {
      provider: 'google',
      purchaseTokens: purchases.map((payload) => encodeMockIapReceipt(payload)),
    };
  },
};

const liveUnavailable = async (): Promise<never> => {
  throw new Error('真实应用内购买需在真机接入应用商店 SDK 并配置商品（当前未打包商店 SDK）');
};

const liveIapClient: IapClient = {
  mode: 'live',
  purchase: liveUnavailable,
  restore: liveUnavailable,
};

export const iapClient: IapClient = IAP_MODE === 'live' ? liveIapClient : mockIapClient;
export const PRO_MONTHLY_PRODUCT_ID = PRO_PRODUCT_IDS.monthly;
export const PRO_YEARLY_PRODUCT_ID = PRO_PRODUCT_IDS.yearly;
