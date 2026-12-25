import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { PRO_PRODUCT_IDS } from '@yai/shared';
import { AppleIapVerifier } from '../src/modules/subscriptions/apple-iap-provider';
import { GoogleIapVerifier } from '../src/modules/subscriptions/google-iap-provider';
import { IapProviderError } from '../src/modules/subscriptions/iap-provider';

const PRODUCT_IDS = [PRO_PRODUCT_IDS.monthly, PRO_PRODUCT_IDS.yearly];
const servers: Array<ReturnType<typeof createServer>> = [];

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    if (server) {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});

async function startServer(
  handler: (req: IncomingMessage, res: ServerResponse, body: string) => void | Promise<void>,
): Promise<string> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      void Promise.resolve(handler(req, res, Buffer.concat(chunks).toString('utf8'))).catch((error) => {
        res.writeHead(500);
        res.end(String(error));
      });
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

function appleBody(items: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    status: 0,
    environment: 'Sandbox',
    bundle_id: 'com.yai.agent',
    latest_receipt_info: items,
    ...extra,
  });
}

const now = new Date('2026-12-25T08:00:00.000Z');

describe('AppleIapVerifier (verifyReceipt protocol)', () => {
  it('sends receipt-data + shared secret, retries sandbox on 21007 and maps the latest transaction', async () => {
    const productionRequests: Array<Record<string, unknown>> = [];
    const sandboxRequests: Array<Record<string, unknown>> = [];
    const productionUrl = await startServer((_req, res, body) => {
      productionRequests.push(JSON.parse(body) as Record<string, unknown>);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 21007 }));
    });
    const sandboxUrl = await startServer((req, res, body) => {
      sandboxRequests.push({ path: req.url, ...(JSON.parse(body) as Record<string, unknown>) });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        appleBody([
          {
            product_id: PRO_PRODUCT_IDS.monthly,
            original_transaction_id: 'orig-apple-1',
            transaction_id: 'tx-old',
            expires_date_ms: String(now.getTime() + 60_000),
          },
          {
            product_id: PRO_PRODUCT_IDS.yearly,
            original_transaction_id: 'orig-apple-1',
            transaction_id: 'tx-new',
            expires_date_ms: String(now.getTime() + 30 * 86_400_000),
          },
        ]),
      );
    });
    const verifier = new AppleIapVerifier({
      baseUrl: productionUrl,
      sandboxBaseUrl: sandboxUrl,
      sharedSecret: 'apple-shared-secret',
      bundleId: 'com.yai.agent',
      productIds: PRODUCT_IDS,
      timeoutMs: 2000,
    });

    const purchase = await verifier.verify({ receipt: 'base64-receipt', now });
    expect(purchase).toMatchObject({
      provider: 'apple',
      productId: PRO_PRODUCT_IDS.yearly,
      originalTransactionId: 'orig-apple-1',
      transactionId: 'tx-new',
      status: 'active',
      environment: 'sandbox',
    });
    expect(productionRequests[0]).toMatchObject({
      'receipt-data': 'base64-receipt',
      password: 'apple-shared-secret',
      'exclude-old-transactions': true,
    });
    expect(sandboxRequests[0]).toMatchObject({ path: '/verifyReceipt', 'receipt-data': 'base64-receipt' });
  });

  it('restores multiple subscription chains with the latest transaction per original id', async () => {
    const baseUrl = await startServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        appleBody([
          {
            product_id: PRO_PRODUCT_IDS.monthly,
            original_transaction_id: 'orig-a',
            transaction_id: 'a1',
            expires_date_ms: String(now.getTime() + 60_000),
          },
          {
            product_id: PRO_PRODUCT_IDS.monthly,
            original_transaction_id: 'orig-a',
            transaction_id: 'a2',
            expires_date_ms: String(now.getTime() + 10 * 86_400_000),
          },
          {
            product_id: PRO_PRODUCT_IDS.yearly,
            original_transaction_id: 'orig-b',
            transaction_id: 'b1',
            expires_date_ms: String(now.getTime() - 1000),
          },
        ]),
      );
    });
    const verifier = new AppleIapVerifier({
      baseUrl,
      sandboxBaseUrl: baseUrl,
      sharedSecret: 'secret',
      productIds: PRODUCT_IDS,
    });
    const purchases = await verifier.restore({ receipt: 'receipt', now });
    expect(purchases).toHaveLength(2);
    const a = purchases.find((item) => item.originalTransactionId === 'orig-a');
    const b = purchases.find((item) => item.originalTransactionId === 'orig-b');
    expect(a).toMatchObject({ transactionId: 'a2', status: 'active' });
    expect(b).toMatchObject({ transactionId: 'b1', status: 'expired' });
  });

  it('maps store status codes, bundle mismatch and HTTP failures to stable provider error kinds', async () => {
    let mode: 'invalid' | 'unavailable' | 'bundle' | 'http503' | 'http401' | 'malformed' = 'invalid';
    const baseUrl = await startServer((_req, res) => {
      if (mode === 'http503') {
        res.writeHead(503, { 'content-type': 'application/json' });
        res.end('{"error":"store down"}');
        return;
      }
      if (mode === 'http401') {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end('{"error":"unauthorized"}');
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      if (mode === 'invalid') {
        res.end(JSON.stringify({ status: 21003 }));
      } else if (mode === 'unavailable') {
        res.end(JSON.stringify({ status: 21005 }));
      } else if (mode === 'bundle') {
        res.end(
          appleBody(
            [
              {
                product_id: PRO_PRODUCT_IDS.monthly,
                original_transaction_id: 'orig-bundle',
                expires_date_ms: String(now.getTime() + 60_000),
              },
            ],
            { bundle_id: 'com.other.app' },
          ),
        );
      } else {
        res.end('not-json');
      }
    });
    const verifier = new AppleIapVerifier({
      baseUrl,
      sandboxBaseUrl: baseUrl,
      sharedSecret: 'secret',
      bundleId: 'com.yai.agent',
      productIds: PRODUCT_IDS,
    });

    await expect(verifier.verify({ receipt: 'r', now })).rejects.toMatchObject({
      kind: 'invalid_receipt',
      reason: 'apple_status_21003',
    });
    mode = 'unavailable';
    await expect(verifier.verify({ receipt: 'r', now })).rejects.toMatchObject({
      kind: 'provider_unavailable',
      retryable: true,
    });
    mode = 'bundle';
    await expect(verifier.verify({ receipt: 'r', now })).rejects.toMatchObject({
      kind: 'invalid_receipt',
      reason: 'bundle_mismatch',
    });
    mode = 'http503';
    await expect(verifier.verify({ receipt: 'r', now })).rejects.toMatchObject({
      kind: 'provider_unavailable',
      retryable: true,
    });
    mode = 'http401';
    await expect(verifier.verify({ receipt: 'r', now })).rejects.toMatchObject({
      kind: 'provider_error',
      retryable: false,
    });
    mode = 'malformed';
    await expect(verifier.verify({ receipt: 'r', now })).rejects.toMatchObject({
      kind: 'provider_error',
    });
    // 收据 / 密钥不会出现在错误信息中
    const error = await verifier
      .verify({ receipt: 'super-secret-receipt', now })
      .catch((err: unknown) => err);
    expect(error).toBeInstanceOf(IapProviderError);
    expect(String((error as Error).message)).not.toContain('super-secret-receipt');
    expect(String((error as Error).message)).not.toContain('secret');
  });

  it('maps network failures / timeouts to provider_unavailable', async () => {
    const slowUrl = await startServer(async (_req, res) => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 0 }));
    });
    const verifier = new AppleIapVerifier({
      baseUrl: slowUrl,
      sandboxBaseUrl: slowUrl,
      sharedSecret: 'secret',
      productIds: PRODUCT_IDS,
      timeoutMs: 50,
    });
    await expect(verifier.verify({ receipt: 'r', now })).rejects.toMatchObject({
      kind: 'provider_unavailable',
      retryable: true,
    });
  });
});

describe('GoogleIapVerifier (Android Publisher subscriptionsv2)', () => {
  it('calls the subscriptionsv2 endpoint with bearer auth and maps active / canceled / expired states', async () => {
    const requests: Array<{ url: string; auth: string | undefined }> = [];
    let state = 'SUBSCRIPTION_STATE_ACTIVE';
    let expiry = new Date(now.getTime() + 10 * 86_400_000).toISOString();
    let productId: string = PRO_PRODUCT_IDS.monthly;
    let linked: string | undefined;
    const baseUrl = await startServer((req, res) => {
      requests.push({ url: req.url ?? '', auth: req.headers.authorization });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          subscriptionState: state,
          latestOrderId: 'GPA.1234',
          ...(linked ? { linkedPurchaseToken: linked } : {}),
          lineItems: [{ productId, expiryTime: expiry }],
        }),
      );
    });
    const verifier = new GoogleIapVerifier({
      baseUrl,
      accessToken: 'google-access-token',
      packageName: 'com.yai.agent',
      productIds: PRODUCT_IDS,
      timeoutMs: 2000,
    });

    const active = await verifier.verify({ purchaseToken: 'token-abc', now });
    expect(active).toMatchObject({
      provider: 'google',
      productId: PRO_PRODUCT_IDS.monthly,
      originalTransactionId: 'token-abc',
      transactionId: 'GPA.1234',
      status: 'active',
    });
    expect(requests[0]).toMatchObject({
      url: '/androidpublisher/v3/applications/com.yai.agent/purchases/subscriptionsv2/tokens/token-abc',
      auth: 'Bearer google-access-token',
    });

    // 已取消自动续费但尚未到期：仍为 active；使用 linkedPurchaseToken 作为稳定原始交易 id
    state = 'SUBSCRIPTION_STATE_CANCELED';
    linked = 'token-original';
    const canceled = await verifier.verify({ purchaseToken: 'token-renewed', now });
    expect(canceled).toMatchObject({ status: 'active', originalTransactionId: 'token-original' });

    // 已过期
    state = 'SUBSCRIPTION_STATE_EXPIRED';
    linked = undefined;
    expiry = new Date(now.getTime() - 1000).toISOString();
    const expired = await verifier.verify({ purchaseToken: 'token-expired', now });
    expect(expired.status).toBe('expired');

    // 待支付 / 宽限期
    state = 'SUBSCRIPTION_STATE_PENDING';
    expiry = new Date(now.getTime() + 60_000).toISOString();
    expect((await verifier.verify({ purchaseToken: 'token-pending', now })).status).toBe('pending');

    state = 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD';
    expect((await verifier.verify({ purchaseToken: 'token-grace', now })).status).toBe('active');

    // 期望商品与返回商品不一致
    await expect(
      verifier.verify({ purchaseToken: 'token-abc', productId: PRO_PRODUCT_IDS.yearly, now }),
    ).rejects.toMatchObject({ kind: 'product_mismatch' });
  });

  it('maps HTTP errors, malformed responses and unknown states', async () => {
    let mode: '404' | '401' | '503' | 'unknown' | 'malformed' | 'other-product' = '404';
    const baseUrl = await startServer((_req, res) => {
      if (mode === '404') {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end('{"error":{"message":"not found"}}');
        return;
      }
      if (mode === '401') {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end('{"error":{"message":"invalid credentials"}}');
        return;
      }
      if (mode === '503') {
        res.writeHead(503, { 'content-type': 'application/json' });
        res.end('{"error":{"message":"unavailable"}}');
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      if (mode === 'malformed') {
        res.end('nope');
        return;
      }
      res.end(
        JSON.stringify({
          subscriptionState: mode === 'unknown' ? 'SUBSCRIPTION_STATE_MYSTERY' : 'SUBSCRIPTION_STATE_ACTIVE',
          lineItems: [
            {
              productId: mode === 'other-product' ? 'other.product' : PRO_PRODUCT_IDS.monthly,
              expiryTime: new Date(now.getTime() + 60_000).toISOString(),
            },
          ],
        }),
      );
    });
    const verifier = new GoogleIapVerifier({
      baseUrl,
      accessToken: 'google-access-token',
      packageName: 'com.yai.agent',
      productIds: PRODUCT_IDS,
    });

    await expect(verifier.verify({ purchaseToken: 't', now })).rejects.toMatchObject({
      kind: 'invalid_receipt',
      reason: 'http_404',
    });
    mode = '401';
    await expect(verifier.verify({ purchaseToken: 't', now })).rejects.toMatchObject({
      kind: 'provider_error',
      retryable: false,
    });
    mode = '503';
    await expect(verifier.verify({ purchaseToken: 't', now })).rejects.toMatchObject({
      kind: 'provider_unavailable',
      retryable: true,
    });
    mode = 'unknown';
    await expect(verifier.verify({ purchaseToken: 't', now })).rejects.toMatchObject({
      kind: 'provider_error',
    });
    mode = 'malformed';
    await expect(verifier.verify({ purchaseToken: 't', now })).rejects.toMatchObject({
      kind: 'provider_error',
    });
    mode = 'other-product';
    await expect(verifier.verify({ purchaseToken: 't', now })).rejects.toMatchObject({
      kind: 'product_mismatch',
    });
  });

  it('restores multiple purchase tokens and dedupes by original transaction id', async () => {
    const baseUrl = await startServer((req, res) => {
      const token = req.url?.split('/').pop() ?? '';
      res.writeHead(200, { 'content-type': 'application/json' });
      const expiry =
        token === 'short' ? now.getTime() + 3600_000 : now.getTime() + 30 * 86_400_000;
      res.end(
        JSON.stringify({
          subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
          lineItems: [
            {
              productId: PRO_PRODUCT_IDS.monthly,
              expiryTime: new Date(expiry).toISOString(),
            },
          ],
        }),
      );
    });
    const verifier = new GoogleIapVerifier({
      baseUrl,
      accessToken: 'google-access-token',
      packageName: 'com.yai.agent',
      productIds: PRODUCT_IDS,
    });
    const purchases = await verifier.restore({ purchaseTokens: ['short', 'long'], now });
    expect(purchases).toHaveLength(2);
    expect(purchases.map((item) => item.originalTransactionId).sort()).toEqual(['long', 'short']);
  });
});
