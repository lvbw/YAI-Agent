import type { FetchLike } from '@yai/shared';
import { getIapProductIds, type Env } from '../../env';
import { AppleIapVerifier } from './apple-iap-provider';
import { GoogleIapVerifier } from './google-iap-provider';
import type { IapProviderMap } from './iap-provider';
import { MockIapVerifier } from './mock-iap-provider';

/** 按 IAP_MODE 创建可插拔的商店校验 provider：mock 零外部依赖；live 走 Apple / Google 真实协议。 */
export function createIapProviders(env: Env, fetchImpl?: FetchLike): IapProviderMap {
  const productIds = getIapProductIds(env);
  if (env.IAP_MODE === 'mock') {
    return {
      apple: new MockIapVerifier({ provider: 'apple', productIds }),
      google: new MockIapVerifier({ provider: 'google', productIds }),
    };
  }
  return {
    apple: new AppleIapVerifier({
      baseUrl: env.IAP_APPLE_BASE_URL,
      sandboxBaseUrl: env.IAP_APPLE_SANDBOX_BASE_URL,
      sharedSecret: env.IAP_APPLE_SHARED_SECRET,
      bundleId: env.IAP_APPLE_BUNDLE_ID,
      productIds,
      timeoutMs: env.IAP_PROVIDER_TIMEOUT_MS,
      ...(fetchImpl ? { fetchImpl } : {}),
    }),
    google: new GoogleIapVerifier({
      baseUrl: env.IAP_GOOGLE_BASE_URL,
      accessToken: env.IAP_GOOGLE_ACCESS_TOKEN,
      packageName: env.IAP_GOOGLE_PACKAGE_NAME,
      productIds,
      timeoutMs: env.IAP_PROVIDER_TIMEOUT_MS,
      ...(fetchImpl ? { fetchImpl } : {}),
    }),
  };
}
