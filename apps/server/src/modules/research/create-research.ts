import type { Env } from '../../env';
import { HttpContentFetcher } from './content-fetcher';
import { createSearchProvider, MockContentFetcher, type ContentFetcher, type SearchProvider } from './search-provider';

/** 按 YAI_SEARCH_MODE 组装搜索与抓取 provider；mock 模式完全离线。 */
export function createResearchProviders(env: Env): { search: SearchProvider; fetcher: ContentFetcher } {
  if (env.YAI_SEARCH_MODE === 'mock') {
    return { search: createSearchProvider(env), fetcher: new MockContentFetcher() };
  }
  return {
    search: createSearchProvider(env),
    fetcher: new HttpContentFetcher({
      timeoutMs: env.YAI_FETCH_TIMEOUT_MS,
      maxBytes: env.YAI_FETCH_MAX_BYTES,
      maxRedirects: env.YAI_FETCH_MAX_REDIRECTS,
      allowPrivateHosts: env.YAI_ALLOW_PRIVATE_FETCH,
    }),
  };
}
