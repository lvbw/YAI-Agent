import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/env';

const upstreamSource = {
  NODE_ENV: 'test',
  YAI_MODEL_MODE: 'upstream',
  YAI_CLOUD_BASE_URL: 'https://cloud.example.com/v1',
  YAI_CLOUD_API_KEY: 'upstream-secret-key',
  YAI_CLOUD_MODEL_FAST: 'fast-model',
  YAI_CLOUD_MODEL_DEEP: 'deep-model',
};

describe('loadEnv upstream config', () => {
  it('defaults to mock mode without upstream credentials or new timeout variables', () => {
    const env = loadEnv({ NODE_ENV: 'test' });
    expect(env.YAI_MODEL_MODE).toBe('mock');
    expect(env.YAI_UPSTREAM_TIMEOUT_MS).toBe(15_000);
    expect(env.YAI_UPSTREAM_STREAM_IDLE_TIMEOUT_MS).toBe(60_000);
    expect(env.YAI_UPSTREAM_MAX_RETRIES).toBe(2);
    expect(env.YAI_UPSTREAM_RETRY_BASE_DELAY_MS).toBe(300);
    expect(env.YAI_UPSTREAM_RETRY_MAX_DELAY_MS).toBe(5_000);
  });

  it('accepts upstream mode with all required vars and numeric overrides', () => {
    const env = loadEnv({
      ...upstreamSource,
      YAI_UPSTREAM_TIMEOUT_MS: '3000',
      YAI_UPSTREAM_STREAM_IDLE_TIMEOUT_MS: '12000',
      YAI_UPSTREAM_MAX_RETRIES: '1',
      YAI_UPSTREAM_RETRY_BASE_DELAY_MS: '50',
      YAI_UPSTREAM_RETRY_MAX_DELAY_MS: '500',
    });
    expect(env).toMatchObject({
      YAI_MODEL_MODE: 'upstream',
      YAI_CLOUD_BASE_URL: 'https://cloud.example.com/v1',
      YAI_UPSTREAM_TIMEOUT_MS: 3000,
      YAI_UPSTREAM_STREAM_IDLE_TIMEOUT_MS: 12000,
      YAI_UPSTREAM_MAX_RETRIES: 1,
      YAI_UPSTREAM_RETRY_BASE_DELAY_MS: 50,
      YAI_UPSTREAM_RETRY_MAX_DELAY_MS: 500,
    });
  });

  it('fails fast when upstream variables are missing or blank', () => {
    const { YAI_CLOUD_API_KEY: _key, YAI_CLOUD_MODEL_DEEP: _deep, ...partial } = upstreamSource;
    expect(() => loadEnv({ ...partial, YAI_CLOUD_MODEL_FAST: '   ' })).toThrow(
      /YAI_CLOUD_API_KEY.*YAI_CLOUD_MODEL_FAST.*YAI_CLOUD_MODEL_DEEP|缺少环境变量/,
    );
    try {
      loadEnv({ ...partial, YAI_CLOUD_MODEL_FAST: '   ' });
    } catch (error) {
      const message = String((error as Error).message);
      expect(message).toContain('YAI_CLOUD_API_KEY');
      expect(message).toContain('YAI_CLOUD_MODEL_FAST');
      expect(message).toContain('YAI_CLOUD_MODEL_DEEP');
    }
  });

  it('enforces https for non-local upstream and allows localhost http only outside production', () => {
    expect(() => loadEnv({ ...upstreamSource, YAI_CLOUD_BASE_URL: 'http://cloud.example.com/v1' })).toThrow(/https/);
    expect(() => loadEnv({ ...upstreamSource, YAI_CLOUD_BASE_URL: 'not-a-url' })).toThrow(/URL/);
    expect(() =>
      loadEnv({ ...upstreamSource, YAI_CLOUD_BASE_URL: 'https://user:pass@cloud.example.com/v1' }),
    ).toThrow(/用户名或密码/);
    expect(() => loadEnv({ ...upstreamSource, YAI_CLOUD_BASE_URL: 'ftp://cloud.example.com/v1' })).toThrow(/http/);

    expect(
      loadEnv({ ...upstreamSource, NODE_ENV: 'development', YAI_CLOUD_BASE_URL: 'http://127.0.0.1:8788/v1' })
        .YAI_CLOUD_BASE_URL,
    ).toBe('http://127.0.0.1:8788/v1');
    expect(() =>
      loadEnv({
        ...upstreamSource,
        NODE_ENV: 'production',
        AUTH_CODE_SECRET: 'prod-secret',
        YAI_CLOUD_BASE_URL: 'http://127.0.0.1:8788/v1',
      }),
    ).toThrow(/生产环境.*https/);
  });

  it('rejects out-of-range upstream retry/timeout settings', () => {
    expect(() => loadEnv({ ...upstreamSource, YAI_UPSTREAM_MAX_RETRIES: '9' })).toThrow();
    expect(() => loadEnv({ ...upstreamSource, YAI_UPSTREAM_TIMEOUT_MS: '0' })).toThrow();
  });
});

describe('loadEnv research & document pipeline config', () => {
  it('defaults to local mock providers with zero external dependencies', () => {
    const env = loadEnv({ NODE_ENV: 'test' });
    expect(env).toMatchObject({
      STORAGE_DRIVER: 'local',
      YAI_EMBEDDING_MODE: 'mock',
      YAI_EMBEDDING_DIMENSIONS: 384,
      YAI_SEARCH_MODE: 'mock',
      YAI_ALLOW_PRIVATE_FETCH: false,
      YAI_RESEARCH_MIN_SOURCES: 5,
      YAI_RESEARCH_MAX_SOURCES: 8,
      YAI_DOCUMENT_TOP_K: 5,
      YAI_DOCUMENT_MAX_DISTANCE: 0,
      YAI_CHUNK_SIZE: 800,
      YAI_CHUNK_OVERLAP: 100,
    });
  });

  it('validates openai-compatible embedding configuration', () => {
    expect(() => loadEnv({ NODE_ENV: 'test', YAI_EMBEDDING_MODE: 'openai-compatible' })).toThrow(
      /YAI_EMBEDDING_BASE_URL.*YAI_EMBEDDING_MODEL/,
    );
    expect(() =>
      loadEnv({
        NODE_ENV: 'test',
        YAI_EMBEDDING_MODE: 'openai-compatible',
        YAI_EMBEDDING_BASE_URL: 'http://embed.example.com/v1',
        YAI_EMBEDDING_API_KEY: 'k',
        YAI_EMBEDDING_MODEL: 'm',
      }),
    ).toThrow(/https/);
    expect(() =>
      loadEnv({
        NODE_ENV: 'test',
        YAI_EMBEDDING_MODE: 'openai-compatible',
        YAI_EMBEDDING_BASE_URL: 'https://embed.example.com/v1',
        YAI_EMBEDDING_MODEL: 'm',
      }),
    ).toThrow(/YAI_EMBEDDING_API_KEY/);
    expect(
      loadEnv({
        NODE_ENV: 'test',
        YAI_EMBEDDING_MODE: 'openai-compatible',
        YAI_EMBEDDING_BASE_URL: 'http://127.0.0.1:11434/v1',
        YAI_EMBEDDING_MODEL: 'nomic-embed-text',
        YAI_EMBEDDING_DIMENSIONS: '768',
      }),
    ).toMatchObject({ YAI_EMBEDDING_MODE: 'openai-compatible', YAI_EMBEDDING_DIMENSIONS: 768 });
  });

  it('validates tavily / searxng search configuration', () => {
    expect(() => loadEnv({ NODE_ENV: 'test', YAI_SEARCH_MODE: 'tavily' })).toThrow(/YAI_SEARCH_API_KEY/);
    expect(
      loadEnv({ NODE_ENV: 'test', YAI_SEARCH_MODE: 'tavily', YAI_SEARCH_API_KEY: 'tvly-key' }).YAI_SEARCH_MODE,
    ).toBe('tavily');
    expect(() =>
      loadEnv({
        NODE_ENV: 'test',
        YAI_SEARCH_MODE: 'tavily',
        YAI_SEARCH_API_KEY: 'tvly-key',
        YAI_SEARCH_BASE_URL: 'http://search.example.com',
      }),
    ).toThrow(/https/);
    expect(() => loadEnv({ NODE_ENV: 'test', YAI_SEARCH_MODE: 'searxng' })).toThrow(/YAI_SEARCH_BASE_URL/);
    expect(
      loadEnv({
        NODE_ENV: 'test',
        YAI_SEARCH_MODE: 'searxng',
        YAI_SEARCH_BASE_URL: 'http://127.0.0.1:8080',
      }).YAI_SEARCH_MODE,
    ).toBe('searxng');
  });

  it('rejects unsafe or inconsistent pipeline settings', () => {
    expect(() =>
      loadEnv({ NODE_ENV: 'production', AUTH_CODE_SECRET: 'secret', YAI_ALLOW_PRIVATE_FETCH: 'true' }),
    ).toThrow(/YAI_ALLOW_PRIVATE_FETCH/);
    expect(() => loadEnv({ NODE_ENV: 'test', YAI_CHUNK_SIZE: '200', YAI_CHUNK_OVERLAP: '200' })).toThrow(/YAI_CHUNK_OVERLAP/);
    expect(() =>
      loadEnv({ NODE_ENV: 'test', YAI_RESEARCH_MIN_SOURCES: '8', YAI_RESEARCH_MAX_SOURCES: '5' }),
    ).toThrow(/YAI_RESEARCH_MIN_SOURCES/);
  });
});

describe('loadEnv IAP & guest config', () => {
  it('defaults to zero-dependency mock IAP and 1 guest chat session defaults', () => {
    const env = loadEnv({ NODE_ENV: 'test' });
    expect(env).toMatchObject({
      IAP_MODE: 'mock',
      IAP_PRODUCT_IDS: 'yai.pro.monthly,yai.pro.yearly',
      IAP_PROVIDER_TIMEOUT_MS: 10_000,
      GUEST_SESSION_TTL_SECONDS: 86_400,
      GUEST_MAX_PER_IP_PER_HOUR: 20,
    });
  });

  it('requires live IAP credentials and https endpoints outside local mock', () => {
    expect(() => loadEnv({ NODE_ENV: 'test', IAP_MODE: 'live' })).toThrow(
      /IAP_APPLE_SHARED_SECRET.*IAP_GOOGLE_ACCESS_TOKEN.*IAP_GOOGLE_PACKAGE_NAME/,
    );
    const liveSource = {
      NODE_ENV: 'test',
      IAP_MODE: 'live',
      IAP_APPLE_SHARED_SECRET: 'apple-secret',
      IAP_GOOGLE_ACCESS_TOKEN: 'google-token',
      IAP_GOOGLE_PACKAGE_NAME: 'com.yai.agent',
    };
    const env = loadEnv(liveSource);
    expect(env.IAP_MODE).toBe('live');
    expect(env.IAP_APPLE_BASE_URL).toBe('https://buy.itunes.apple.com');
    expect(env.IAP_GOOGLE_BASE_URL).toBe('https://androidpublisher.googleapis.com');
    // 本地 HTTP 替身仅在非生产允许
    expect(
      loadEnv({ ...liveSource, IAP_GOOGLE_BASE_URL: 'http://127.0.0.1:9999' }).IAP_GOOGLE_BASE_URL,
    ).toBe('http://127.0.0.1:9999');
    expect(() =>
      loadEnv({
        ...liveSource,
        NODE_ENV: 'production',
        AUTH_CODE_SECRET: 'prod-secret',
        IAP_APPLE_BASE_URL: 'http://127.0.0.1:9999',
      }),
    ).toThrow(/https/);
    expect(() =>
      loadEnv({ ...liveSource, IAP_GOOGLE_BASE_URL: 'http://google.example.com' }),
    ).toThrow(/https/);
  });

  it('rejects empty IAP product list', () => {
    expect(() => loadEnv({ NODE_ENV: 'test', IAP_PRODUCT_IDS: ' , ' })).toThrow(/IAP_PRODUCT_IDS/);
  });
});
