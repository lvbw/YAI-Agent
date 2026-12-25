import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import type { QuotaLedgerEntry } from '@yai/shared';
import type { AppController } from '../hooks/useAppController';
import { formatDateTime } from '../core/format';
import { ledgerDeltaText, ledgerMetaSummary, ledgerReasonLabel, ledgerReasonTone } from '../core/ledger';
import { quotaSummaryLabel } from '../core/quota';
import { radius, spacing, useTheme, useThemedStyles, type ThemeTokens } from '../theme';
import { Badge, Button, Card, EmptyHint, ErrorText, Screen } from '../components/ui';

const LEDGER_PAGE_SIZE = 50;

export function LedgerScreen({ controller }: { controller: AppController }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [entries, setEntries] = useState<QuotaLedgerEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const quota = controller.state.quota;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setLoadMoreError(null);
    controller
      .fetchQuotaLedger({ limit: LEDGER_PAGE_SIZE })
      .then((response) => {
        if (cancelled) return;
        setEntries(response.entries);
        setNextCursor(response.nextCursor ?? null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : '额度流水加载失败，请重试');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // 仅在进入页面 / 手动刷新时拉取一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    controller
      .fetchQuotaLedger({ limit: LEDGER_PAGE_SIZE, cursor: nextCursor })
      .then((response) => {
        setEntries((current) => {
          const seen = new Set(current.map((entry) => entry.id));
          return [...current, ...response.entries.filter((entry) => !seen.has(entry.id))];
        });
        setNextCursor(response.nextCursor ?? null);
      })
      .catch((err: unknown) => {
        setLoadMoreError(err instanceof Error ? err.message : '加载更多流水失败，请重试');
      })
      .finally(() => {
        setLoadingMore(false);
      });
  }

  const firstLoading = loading && entries.length === 0;
  const refreshing = loading && entries.length > 0;

  return (
    <Screen contentStyle={styles.content}>
      <View style={styles.headRow}>
        <Pressable style={styles.backButton} onPress={controller.closeAccountPage} accessibilityLabel="返回我的">
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <View style={styles.head}>
          <Text style={styles.eyebrow}>LEDGER</Text>
          <Text style={styles.title}>额度流水</Text>
        </View>
        <Pressable
          style={styles.refreshButton}
          onPress={() => setReloadKey((key) => key + 1)}
          disabled={loading}
          accessibilityLabel="刷新额度流水"
        >
          {refreshing ? (
            <ActivityIndicator size="small" color={tokens.accent.primary} />
          ) : (
            <Text style={styles.refreshText}>刷新</Text>
          )}
        </Pressable>
      </View>

      <Text style={styles.subtitle}>
        记录发送前预估、完成实扣、停止生成扣费、失败不扣与套餐调整；delta 为「已用点数」增量，绝不出现负数。
      </Text>

      {quota ? (
        <Card style={styles.quotaCard}>
          <Text style={styles.quotaLabel}>当前内置额度</Text>
          <Text style={styles.quotaValue}>{quotaSummaryLabel(quota)}</Text>
          <Text style={styles.quotaSub}>
            周期：{formatDateTime(quota.periodStart)} 至 {formatDateTime(quota.periodEnd)}
          </Text>
        </Card>
      ) : null}

      {firstLoading ? (
        <Card style={styles.stateCard}>
          <ActivityIndicator size="small" color={tokens.accent.primary} />
          <Text style={styles.stateText}>正在加载额度流水…</Text>
        </Card>
      ) : null}

      {!firstLoading && error && entries.length === 0 ? (
        <Card style={styles.stateCard}>
          <Text style={styles.stateTitle}>额度流水加载失败</Text>
          <ErrorText text={error} />
          <Button title="重试" size="sm" onPress={() => setReloadKey((key) => key + 1)} />
        </Card>
      ) : null}

      {!firstLoading && !error && entries.length === 0 ? (
        <Card style={styles.stateCard}>
          <Text style={styles.stateTitle}>暂无额度流水</Text>
          <EmptyHint text="使用内置模型发送对话后，会在这里记录预估、实扣、停止 / 失败与套餐调整流水；自有模型（BYOK）不扣平台额度，不产生流水。" />
        </Card>
      ) : null}

      {error && entries.length > 0 ? (
        <Card style={styles.inlineError}>
          <View style={styles.flex}>
            <Text style={styles.stateTitle}>刷新失败，展示上次结果</Text>
            <ErrorText text={error} />
          </View>
          <Button title="重试" size="sm" variant="secondary" onPress={() => setReloadKey((key) => key + 1)} />
        </Card>
      ) : null}

      {entries.length > 0 ? (
        <View style={styles.list}>
          {entries.map((entry) => {
            const detail = ledgerMetaSummary(entry);
            const deltaTone = entry.delta > 0 ? styles.deltaUsed : styles.deltaZero;
            return (
              <Card key={entry.id} style={styles.entryCard}>
                <View style={styles.entryHead}>
                  <Badge label={ledgerReasonLabel(entry.reason)} tone={ledgerReasonTone(entry.reason)} />
                  <Text style={[styles.delta, deltaTone]}>{ledgerDeltaText(entry.delta)}</Text>
                </View>
                {detail ? <Text style={styles.entryDetail}>{detail}</Text> : null}
                <View style={styles.entryFoot}>
                  <Text style={styles.entryTime}>{formatDateTime(entry.createdAt)}</Text>
                  <Text style={styles.entryPeriod}>周期起 {formatDateTime(entry.periodStart)}</Text>
                </View>
              </Card>
            );
          })}
        </View>
      ) : null}

      {entries.length > 0 ? (
        <View style={styles.paging}>
          {loadMoreError ? (
            <Card style={styles.inlineError}>
              <View style={styles.flex}>
                <ErrorText text={loadMoreError} />
              </View>
              <Button title="重试" size="sm" variant="secondary" onPress={loadMore} />
            </Card>
          ) : null}
          {nextCursor ? (
            <Button
              title={loadingMore ? '正在加载更多流水…' : '加载更多流水'}
              variant="secondary"
              size="sm"
              loading={loadingMore}
              disabled={loadingMore}
              onPress={loadMore}
            />
          ) : (
            <Text style={styles.footNote}>已显示全部 {entries.length} 条流水，按时间倒序；详细审计以服务端账本为准。</Text>
          )}
          {nextCursor ? (
            <Text style={styles.footNote}>
              已加载 {entries.length} 条，每次加载 {LEDGER_PAGE_SIZE} 条（游标分页），按时间倒序。
            </Text>
          ) : null}
        </View>
      ) : null}
    </Screen>
  );
}

function createStyles(t: ThemeTokens, fs: (n: number) => number) {
  return StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: spacing.sm },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  backButton: {
    borderWidth: 1,
    borderColor: t.border.default,
    backgroundColor: t.bg.surface,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  backText: { fontSize: fs(12), color: t.accent.primary, fontWeight: '600' },
  head: { flex: 1, gap: 2 },
  eyebrow: { fontSize: fs(11), letterSpacing: 1.2, color: t.accent.primary, fontWeight: '700' },
  title: { fontSize: fs(24), fontWeight: '700', color: t.text.primary },
  refreshButton: {
    minWidth: 56,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: t.border.default,
    backgroundColor: t.bg.surface,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  refreshText: { fontSize: fs(12), color: t.accent.primary, fontWeight: '600' },
  subtitle: { fontSize: fs(12), color: t.text.tertiary, lineHeight: fs(18) },
  quotaCard: { gap: 2 },
  quotaLabel: { fontSize: fs(11), color: t.text.tertiary },
  quotaValue: { fontSize: fs(16), fontWeight: '700', color: t.text.primary },
  quotaSub: { fontSize: fs(11), color: t.text.tertiary },
  stateCard: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl },
  stateTitle: { fontSize: fs(14), fontWeight: '700', color: t.text.primary },
  stateText: { fontSize: fs(12), color: t.text.tertiary },
  inlineError: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  list: { gap: spacing.sm },
  entryCard: { gap: 4, paddingVertical: spacing.md },
  entryHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  delta: { fontSize: fs(14), fontWeight: '700' },
  deltaUsed: { color: t.accent.strong },
  deltaZero: { color: t.text.tertiary },
  entryDetail: { fontSize: fs(12), color: t.text.primary, lineHeight: fs(18) },
  entryFoot: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  entryTime: { fontSize: fs(11), color: t.text.tertiary },
  entryPeriod: { fontSize: fs(11), color: t.text.tertiary },
  paging: { gap: spacing.sm, marginTop: spacing.xs },
  footNote: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(16), marginTop: spacing.xs },
  });
}
