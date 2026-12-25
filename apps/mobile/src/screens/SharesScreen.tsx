import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import type { AppController } from '../hooks/useAppController';
import { formatDateTime } from '../core/format';
import {
  shareIsActive,
  shareLifecycleText,
  shareStatusLabel,
  shareStatusTone,
  type ShareListItem,
} from '../core/shares';
import { radius, spacing, useTheme, useThemedStyles, type ThemeTokens } from '../theme';
import { Badge, Button, Card, EmptyHint, ErrorText, Screen } from '../components/ui';

export function SharesScreen({ controller }: { controller: AppController }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [shares, setShares] = useState<ShareListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    controller
      .fetchShares()
      .then((response) => {
        if (cancelled) return;
        setShares(response.shares);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : '分享列表加载失败，请重试');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // 仅在进入页面 / 手动刷新 / 撤销后重新拉取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  const firstLoading = loading && shares.length === 0;
  const refreshing = loading && shares.length > 0;

  function openShare(share: ShareListItem) {
    if (!shareIsActive(share.status)) {
      controller.showToast('该分享已失效或已撤销，无法打开', 'warn');
      return;
    }
    void Linking.openURL(share.url).catch(() => controller.showToast('无法打开分享链接', 'warn'));
  }

  return (
    <Screen contentStyle={styles.content}>
      <View style={styles.headRow}>
        <Pressable style={styles.backButton} onPress={controller.closeAccountPage} accessibilityLabel="返回我的">
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <View style={styles.head}>
          <Text style={styles.eyebrow}>SHARES</Text>
          <Text style={styles.title}>我的分享</Text>
        </View>
        <Pressable
          style={styles.refreshButton}
          onPress={() => setReloadKey((key) => key + 1)}
          disabled={loading}
          accessibilityLabel="刷新分享列表"
        >
          {refreshing ? (
            <ActivityIndicator size="small" color={tokens.accent.primary} />
          ) : (
            <Text style={styles.refreshText}>刷新</Text>
          )}
        </Pressable>
      </View>

      <Text style={styles.subtitle}>
        只读分享链接仅包含对话文本、模型名称、来源与产物，永不含 Key 或本机配置；撤销后立即失效（访问返回 410），不可恢复。
      </Text>

      {firstLoading ? (
        <Card style={styles.stateCard}>
          <ActivityIndicator size="small" color={tokens.accent.primary} />
          <Text style={styles.stateText}>正在加载分享列表…</Text>
        </Card>
      ) : null}

      {!firstLoading && error && shares.length === 0 ? (
        <Card style={styles.stateCard}>
          <Text style={styles.stateTitle}>分享列表加载失败</Text>
          <ErrorText text={error} />
          <Button title="重试" size="sm" onPress={() => setReloadKey((key) => key + 1)} />
        </Card>
      ) : null}

      {!firstLoading && !error && shares.length === 0 ? (
        <Card style={styles.stateCard}>
          <Text style={styles.stateTitle}>还没有分享链接</Text>
          <EmptyHint text="在对话页右上角「会话」浮层中点击「分享当前对话」，即可生成公开只读链接；本页可统一复制、打开或撤销。" />
          <Button
            title="去分享当前对话"
            size="sm"
            onPress={() => {
              controller.closeAccountPage();
              controller.navigate('chat');
              controller.openSheet({ type: 'sessions' });
            }}
          />
        </Card>
      ) : null}

      {error && shares.length > 0 ? (
        <Card style={styles.inlineError}>
          <View style={styles.flex}>
            <Text style={styles.stateTitle}>刷新失败，展示上次结果</Text>
            <ErrorText text={error} />
          </View>
          <Button title="重试" size="sm" variant="secondary" onPress={() => setReloadKey((key) => key + 1)} />
        </Card>
      ) : null}

      {shares.length > 0 ? (
        <View style={styles.list}>
          {shares.map((share) => {
            const active = shareIsActive(share.status);
            return (
              <Card key={share.token} style={styles.shareCard}>
                <View style={styles.shareHead}>
                  <Text style={styles.shareTitle} numberOfLines={2}>
                    {share.title}
                  </Text>
                  <Badge label={shareStatusLabel(share.status)} tone={shareStatusTone(share.status)} />
                </View>
                <Text style={styles.shareUrl} selectable numberOfLines={2}>
                  {share.url}
                </Text>
                <View style={styles.shareMetaRow}>
                  <Text style={styles.shareMeta}>创建于 {formatDateTime(share.createdAt)}</Text>
                  <Text style={[styles.shareMeta, !active && styles.shareMetaMuted]}>{shareLifecycleText(share)}</Text>
                </View>
                <View style={styles.actionsRow}>
                  <Button
                    title="复制链接"
                    variant="secondary"
                    size="sm"
                    disabled={!active}
                    onPress={() => controller.copyShareLink(share.url)}
                    style={styles.flex}
                  />
                  <Button
                    title="打开"
                    variant="secondary"
                    size="sm"
                    disabled={!active}
                    onPress={() => openShare(share)}
                    style={styles.flex}
                  />
                  <Button
                    title="撤销"
                    variant="danger"
                    size="sm"
                    disabled={!active}
                    onPress={() =>
                      controller.askRevokeShare(share.token, share.title, () => setReloadKey((key) => key + 1))
                    }
                    style={styles.flex}
                  />
                </View>
              </Card>
            );
          })}
        </View>
      ) : null}

      {shares.length > 0 ? (
        <Text style={styles.footNote}>仅显示当前登录账号创建的分享，按创建时间倒序；已撤销 / 已过期的链接不会重新生效。</Text>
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
  stateCard: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl },
  stateTitle: { fontSize: fs(14), fontWeight: '700', color: t.text.primary },
  stateText: { fontSize: fs(12), color: t.text.tertiary },
  inlineError: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  list: { gap: spacing.sm },
  shareCard: { gap: spacing.xs },
  shareHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
  shareTitle: { fontSize: fs(14), fontWeight: '700', color: t.text.primary, flex: 1, lineHeight: fs(20) },
  shareUrl: { fontSize: fs(12), color: t.accent.primary, lineHeight: fs(18) },
  shareMetaRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.xs },
  shareMeta: { fontSize: fs(11), color: t.text.tertiary },
  shareMetaMuted: { color: t.status.danger },
  actionsRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  footNote: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(16), marginTop: spacing.xs },
  });
}
