export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * 进程内滑动窗口限流器（Phase 2 最小实现）。
 * 说明：单实例内存计数，重启即清零；多实例部署需替换为 Redis 实现（见文档待办）。
 */
export class InMemoryRateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly now: () => number) {}

  consume(key: string, rule: RateLimitRule): RateLimitResult {
    if (rule.limit <= 0 || rule.windowMs <= 0) {
      return { allowed: true, retryAfterSeconds: 0 };
    }
    const now = this.now();
    const cutoff = now - rule.windowMs;
    const history = (this.hits.get(key) ?? []).filter((timestamp) => timestamp > cutoff);
    if (history.length >= rule.limit) {
      const oldest = history[0] ?? now;
      const retryAfterMs = Math.max(0, oldest + rule.windowMs - now);
      this.hits.set(key, history);
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
    }
    history.push(now);
    this.hits.set(key, history);
    return { allowed: true, retryAfterSeconds: 0 };
  }
}
