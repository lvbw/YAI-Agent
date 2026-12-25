let counter = 0;

/** 生成局部唯一 id（无需依赖 crypto，兼容 Hermes）。 */
export function createId(prefix: string, now: () => number = Date.now): string {
  counter = (counter + 1) % 1_000_000;
  const time = now().toString(36);
  const seq = counter.toString(36).padStart(3, '0');
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${time}_${seq}${rand}`;
}

export function newServerSessionId(): string {
  return createId('srv');
}
