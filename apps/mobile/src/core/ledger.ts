import { BUILTIN_MODELS, type QuotaLedgerEntry, type QuotaLedgerReason } from '@yai/shared';

export type LedgerTone = 'neutral' | 'primary' | 'amber' | 'blue' | 'danger';

export const LEDGER_REASON_LABELS: Record<QuotaLedgerReason, string> = {
  estimate: '发送前预估',
  charge: '完成实扣',
  stop: '停止生成扣费',
  failure: '失败未扣费',
  adjust: '套餐额度调整',
  refund: '额度退回',
};

export function ledgerReasonLabel(reason: QuotaLedgerReason): string {
  return LEDGER_REASON_LABELS[reason] ?? reason;
}

export function ledgerReasonTone(reason: QuotaLedgerReason): LedgerTone {
  switch (reason) {
    case 'charge':
      return 'primary';
    case 'stop':
      return 'amber';
    case 'failure':
      return 'danger';
    case 'adjust':
      return 'blue';
    case 'refund':
      return 'primary';
    default:
      return 'neutral';
  }
}

/** delta 表示「已用点数 used」的增量；预估 / 失败 / 套餐调整通常为 0。 */
export function ledgerDeltaText(delta: number): string {
  const safe = Number.isFinite(delta) ? delta : 0;
  if (safe > 0) return `已用 +${safe} 点`;
  if (safe < 0) return `已用 ${safe} 点`;
  return '0 点';
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function readNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function builtinModelName(modelId: string): string {
  return BUILTIN_MODELS.find((model) => model.id === modelId)?.name ?? modelId;
}

/** 将流水 meta 摘要为可读说明（仅使用白名单字段，不展示未知敏感内容）。 */
export function ledgerMetaSummary(entry: Pick<QuotaLedgerEntry, 'reason' | 'meta' | 'refId'>): string {
  const meta = entry.meta && typeof entry.meta === 'object' ? entry.meta : {};
  if (entry.reason === 'estimate') {
    const modelId = readString(meta.modelId);
    const modelName = modelId ? builtinModelName(modelId) : null;
    let estimateText: string | null = null;
    if (meta.estimate && typeof meta.estimate === 'object') {
      const record = meta.estimate as Record<string, unknown>;
      const min = readNumber(record.min);
      const max = readNumber(record.max);
      if (min !== null && max !== null) estimateText = `预估 ${min}–${max} 点`;
    }
    const parts = [modelName, estimateText].filter((item): item is string => Boolean(item));
    return parts.join(' · ') || '未产生实际扣费';
  }
  if (entry.reason === 'adjust') {
    const plan = readString(meta.plan);
    const total = readNumber(meta.total);
    const parts: string[] = [];
    if (plan) parts.push(plan === 'pro' ? 'Pro 套餐' : plan === 'free' ? 'Free 套餐' : plan);
    if (total !== null) parts.push(`额度 ${total.toLocaleString()} 点`);
    return parts.join(' · ') || '套餐变更';
  }
  if (entry.reason === 'failure') {
    const errorCode = readString(meta.errorCode);
    return errorCode ? `失败原因：${errorCode}` : '失败不扣额度';
  }
  if (entry.reason === 'stop') return '按已产生内容扣费';
  if (entry.reason === 'charge') return entry.refId ? '按实际消耗扣费' : '实际消耗';
  if (entry.reason === 'refund') return '额度已退回';
  return '';
}
