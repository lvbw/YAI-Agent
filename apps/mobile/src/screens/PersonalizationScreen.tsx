import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  ACCENT_IDS,
  FONT_SIZE_IDS,
  THEME_MODES,
  themeTokensFor,
  type AccentId,
  type FontSizeId,
  type ThemeMode,
} from '@yai/shared';
import type { AppController } from '../hooks/useAppController';
import {
  ACCENT_LABELS,
  FONT_SIZE_LABELS,
  QUICK_COMMAND_SCOPE_LABELS,
  THEME_MODE_LABELS,
  appearanceSummary,
  p1FeatureCopy,
  personaSummary,
  resolvedAppearanceSummary,
} from '../core/personalization';
import { formatDateTime } from '../core/format';
import { radius, spacing, useTheme, useThemedStyles, type ThemeTokens } from '../theme';
import { Badge, Button, Card, Chip, Screen, SectionLabel } from '../components/ui';

export function PersonalizationScreen({ controller }: { controller: AppController }) {
  const { appearance, resolved, updateAppearance } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { state, auth, personalizationSync, featureFlags } = controller;
  const syncBusy = personalizationSync.status === 'loading';
  const memoryCopy = p1FeatureCopy('memory', featureFlags);
  const agentCopy = p1FeatureCopy('customAgents', featureFlags);

  return (
    <Screen contentStyle={styles.content}>
      <View style={styles.headRow}>
        <Pressable style={styles.backButton} onPress={controller.closePersonalizationPage} accessibilityLabel="返回">
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <View style={styles.head}>
          <Text style={styles.eyebrow}>PERSONALIZATION</Text>
          <Text style={styles.title}>个性化</Text>
        </View>
        <Badge label="v1.1" tone="primary" />
      </View>

      <Card style={styles.previewCard}>
        <Text style={styles.previewEyebrow}>PREVIEW</Text>
        <Text style={styles.previewTitle}>按你的设定回答。更简洁，也更像你。</Text>
        <Text style={styles.previewSummary}>{resolvedAppearanceSummary(appearance, resolved.scheme)}</Text>
        <View style={styles.previewBubble}>
          <Text style={styles.previewBubbleText}>
            人设：{personaSummary(state.persona)} · 快捷指令 {state.quickCommands.length} 条
          </Text>
        </View>
        <Text style={styles.previewHint}>
          外观仅保存在本设备，不随账号同步；人设与快捷指令为账号级，未登录时仅保存在本机。
        </Text>
      </Card>

      <SectionLabel title="P0 · 人设、外观与快捷指令" hint="首版必交付" />

      <Pressable
        style={styles.entryCard}
        onPress={() => controller.openPersonalization('persona')}
        accessibilityRole="button"
      >
        <View style={styles.entryHead}>
          <View style={styles.flex}>
            <View style={styles.entryTitleRow}>
              <Text style={styles.entryTitle}>人设与自定义指令</Text>
              <Badge label="P0" tone="primary" />
            </View>
            <Text style={styles.entrySub}>{personaSummary(state.persona)}</Text>
            <Text style={styles.entryHint}>角色、回答风格、自定义指令 · 作用于所有官方智能体的下一轮回复</Text>
          </View>
          <Text style={styles.entryArrow}>›</Text>
        </View>
      </Pressable>

      <Card style={styles.appearanceCard}>
        <View style={styles.entryTitleRow}>
          <Text style={styles.entryTitle}>外观</Text>
          <Badge label="P0" tone="primary" />
          <Text style={styles.appearanceValue}>{appearanceSummary(appearance)}</Text>
        </View>
        <Text style={styles.entryHint}>点击即时生效，不重启、不丢当前会话；按设备记忆，不强制跨端同步。</Text>

        <Text style={styles.groupLabel}>明暗</Text>
        <View style={styles.chipRow}>
          {THEME_MODES.map((mode: ThemeMode) => (
            <Chip
              key={mode}
              label={THEME_MODE_LABELS[mode]}
              active={appearance.mode === mode}
              onPress={() => updateAppearance({ mode })}
            />
          ))}
        </View>

        <Text style={styles.groupLabel}>主题色</Text>
        <View style={styles.chipRow}>
          {ACCENT_IDS.map((accent: AccentId) => {
            const active = appearance.accent === accent;
            const swatch = themeTokensFor(resolved.scheme, accent).accent.primary;
            return (
              <Pressable
                key={accent}
                style={[styles.accentChip, active && styles.accentChipActive]}
                onPress={() => updateAppearance({ accent })}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <View style={[styles.accentSwatch, { backgroundColor: swatch }]} />
                <Text style={[styles.accentChipText, active && styles.accentChipTextActive]}>
                  {ACCENT_LABELS[accent]}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.groupLabel}>字号</Text>
        <View style={styles.chipRow}>
          {FONT_SIZE_IDS.map((font: FontSizeId) => (
            <Chip
              key={font}
              label={FONT_SIZE_LABELS[font]}
              active={appearance.font === font}
              onPress={() => updateAppearance({ font })}
            />
          ))}
        </View>

        <View style={styles.noteBox}>
          <Text style={styles.noteText}>
            启动页保持固定品牌深色封面，不随明暗、主题色或字号变化；主题色只作用于强调、按钮与选中态，不改变错误 / 成功等语义色。
          </Text>
        </View>
      </Card>

      <Pressable
        style={styles.entryCard}
        onPress={() => controller.openPersonalization('quickCommands')}
        accessibilityRole="button"
      >
        <View style={styles.entryHead}>
          <View style={styles.flex}>
            <View style={styles.entryTitleRow}>
              <Text style={styles.entryTitle}>快捷指令</Text>
              <Badge label="P0" tone="primary" />
              <Text style={styles.entryMeta}>
                {state.quickCommands.length} / {controller.personalizationLimits.quickCommands}
              </Text>
            </View>
            <Text style={styles.entrySub}>常用提示词模板 · 按智能体过滤 · 最多 20 条</Text>
            <Text style={styles.entryHint}>
              点击模板只插入输入框：空输入填入、非空追加到光标或末尾，不覆盖、不自动发送。
            </Text>
            {state.quickCommands.length > 0 ? (
              <Text style={styles.scopeLine} numberOfLines={1}>
                {state.quickCommands
                  .slice(0, 4)
                  .map((item) => `${item.title}（${QUICK_COMMAND_SCOPE_LABELS[item.scope]}）`)
                  .join(' · ')}
                {state.quickCommands.length > 4 ? ' …' : ''}
              </Text>
            ) : null}
          </View>
          <Text style={styles.entryArrow}>›</Text>
        </View>
      </Pressable>

      <SectionLabel title="P1 · 逐步开放" hint="入口 / 验收保留，完整能力延后" />
      <View style={styles.listCard}>
        <Pressable style={styles.p1Row} onPress={() => controller.openP1Feature('memory')}>
          <View style={styles.flex}>
            <View style={styles.entryTitleRow}>
              <Text style={styles.rowTitle}>{memoryCopy.title}</Text>
              <Badge label={memoryCopy.badge} tone="amber" />
            </View>
            <Text style={styles.rowSub}>
              {memoryCopy.summary}
              {featureFlags.memory ? ' · 演示 / 测试环境 flag 已开启' : ' · 生产默认关闭'}
            </Text>
          </View>
          <Text style={styles.entryArrow}>›</Text>
        </Pressable>
        <View style={styles.divider} />
        <Pressable style={styles.p1Row} onPress={() => controller.openP1Feature('customAgents')}>
          <View style={styles.flex}>
            <View style={styles.entryTitleRow}>
              <Text style={styles.rowTitle}>{agentCopy.title}</Text>
              <Badge label={agentCopy.badge} tone="amber" />
            </View>
            <Text style={styles.rowSub}>
              {agentCopy.summary}
              {featureFlags.customAgents ? ' · 演示 / 测试环境 flag 已开启' : ' · 生产默认关闭'}
            </Text>
          </View>
          <Text style={styles.entryArrow}>›</Text>
        </Pressable>
      </View>

      <Card style={styles.syncCard}>
        <View style={styles.entryTitleRow}>
          <Text style={styles.entryTitle}>同步状态</Text>
          <Badge
            label={
              auth
                ? personalizationSync.status === 'success'
                  ? '账号已同步'
                  : personalizationSync.status === 'loading'
                    ? '同步中'
                    : personalizationSync.status === 'error'
                      ? '同步失败'
                      : '账号已登录'
                : '仅本机'
            }
            tone={personalizationSync.status === 'error' ? 'danger' : auth ? 'primary' : 'neutral'}
          />
        </View>
        <Text style={styles.entryHint}>
          {auth
            ? '人设与快捷指令保存在账号；保存时携带 baseVersion，若其他设备已更新会返回 409 并提示，草稿不会丢失。'
            : '未登录：人设与快捷指令仅保存在本机；登录后同步到账号（外观始终仅本机）。'}
        </Text>
        {personalizationSync.error ? (
          <Text style={styles.errorText}>{personalizationSync.error}</Text>
        ) : null}
        {auth && personalizationSync.lastSyncedAt && personalizationSync.status !== 'loading' ? (
          <Text style={styles.rowSub}>上次同步：{formatDateTime(personalizationSync.lastSyncedAt)}</Text>
        ) : null}
        <View style={styles.syncActions}>
          {auth ? (
            <Button
              title={syncBusy ? '正在同步…' : '立即同步'}
              variant="secondary"
              size="sm"
              loading={syncBusy}
              disabled={syncBusy}
              onPress={controller.syncPersonalization}
              style={styles.flex}
            />
          ) : (
            <Button
              title="登录后同步个性化"
              variant="secondary"
              size="sm"
              onPress={() => controller.openLogin('登录后把人设与快捷指令同步到账号')}
              style={styles.flex}
            />
          )}
          <Button
            title="完成"
            size="sm"
            onPress={controller.closePersonalizationPage}
            style={styles.flex}
          />
        </View>
      </Card>
    </Screen>
  );
}

function createStyles(t: ThemeTokens, fs: (n: number) => number) {
  return StyleSheet.create({
    flex: { flex: 1 },
    content: { gap: spacing.sm },
    headRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.xs },
    backButton: {
      borderWidth: 1,
      borderColor: t.border.default,
      backgroundColor: t.bg.surface,
      borderRadius: radius.pill,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    backText: { fontSize: fs(12), color: t.accent.primary, fontWeight: '700' },
    head: { flex: 1, gap: 2 },
    eyebrow: { fontSize: fs(10), letterSpacing: 1.2, color: t.accent.primary, fontWeight: '700' },
    title: { fontSize: fs(24), fontWeight: '700', color: t.text.primary },
    previewCard: { backgroundColor: t.accent.soft, borderColor: t.accent.primary },
    previewEyebrow: { fontSize: fs(10), letterSpacing: 1.2, color: t.accent.primary, fontWeight: '700' },
    previewTitle: { fontSize: fs(18), fontWeight: '700', color: t.text.primary, lineHeight: fs(25) },
    previewSummary: { fontSize: fs(13), color: t.accent.strong, fontWeight: '600' },
    previewBubble: {
      backgroundColor: t.bg.surface,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: t.border.default,
      padding: spacing.md,
    },
    previewBubbleText: { fontSize: fs(12), color: t.text.primary, lineHeight: fs(18) },
    previewHint: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(16) },
    entryCard: {
      backgroundColor: t.bg.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: t.border.default,
      padding: spacing.lg,
    },
    entryHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    entryTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
    entryTitle: { fontSize: fs(15), fontWeight: '700', color: t.text.primary },
    entrySub: { fontSize: fs(12), color: t.text.secondary, marginTop: 4, lineHeight: fs(18) },
    entryHint: { fontSize: fs(11), color: t.text.tertiary, marginTop: 4, lineHeight: fs(17) },
    entryMeta: { fontSize: fs(11), color: t.accent.primary, fontWeight: '700' },
    entryArrow: { fontSize: fs(20), color: t.text.tertiary, paddingHorizontal: 4 },
    scopeLine: { fontSize: fs(11), color: t.text.tertiary, marginTop: 6 },
    appearanceCard: { gap: spacing.sm },
    appearanceValue: { fontSize: fs(11), color: t.accent.primary, fontWeight: '600' },
    groupLabel: { fontSize: fs(12), color: t.text.tertiary, fontWeight: '700', marginTop: spacing.xs },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    accentChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderWidth: 1,
      borderColor: t.border.default,
      borderRadius: radius.pill,
      paddingHorizontal: 10,
      paddingVertical: 6,
      backgroundColor: t.bg.surface,
    },
    accentChipActive: { borderColor: t.accent.primary, backgroundColor: t.accent.soft },
    accentSwatch: { width: 12, height: 12, borderRadius: 6 },
    accentChipText: { fontSize: fs(12), color: t.text.primary },
    accentChipTextActive: { color: t.accent.primary, fontWeight: '700' },
    noteBox: {
      marginTop: spacing.xs,
      backgroundColor: t.bg.subtle,
      borderRadius: radius.md,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: t.border.default,
    },
    noteText: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(17) },
    listCard: {
      backgroundColor: t.bg.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: t.border.default,
      overflow: 'hidden',
    },
    p1Row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    divider: { height: 1, backgroundColor: t.border.default },
    rowTitle: { fontSize: fs(14), fontWeight: '600', color: t.text.primary },
    rowSub: { fontSize: fs(11), color: t.text.tertiary, marginTop: 2, lineHeight: fs(16) },
    syncCard: { marginTop: spacing.xs },
    syncActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm, flexWrap: 'wrap' },
    errorText: { fontSize: fs(12), color: t.status.danger, lineHeight: fs(17) },
  });
}
