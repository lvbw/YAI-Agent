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
