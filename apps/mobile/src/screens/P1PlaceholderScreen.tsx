import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { AppController } from '../hooks/useAppController';
import { P1_FEATURE_LABELS, p1FeatureCopy } from '../core/personalization';
import { radius, spacing, useThemedStyles, type ThemeTokens } from '../theme';
import { Badge, Button, Card, Screen, SectionLabel } from '../components/ui';

export function P1PlaceholderScreen({ controller }: { controller: AppController }) {
  const styles = useThemedStyles(createStyles);
  const feature = controller.p1Feature ?? 'memory';
  const copy = p1FeatureCopy(feature, controller.featureFlags);

  return (
    <Screen contentStyle={styles.content}>
      <View style={styles.headRow}>
        <Pressable style={styles.backButton} onPress={controller.closePersonalizationPage} accessibilityLabel="返回">
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <View style={styles.head}>
          <Text style={styles.eyebrow}>{copy.eyebrow}</Text>
          <Text style={styles.title}>{P1_FEATURE_LABELS[feature]}</Text>
        </View>
        <Badge label={copy.badge} tone="amber" />
      </View>

      <Card style={styles.heroCard}>
        <Text style={styles.heroBadge}>P1 · 逐步开放</Text>
        <Text style={styles.heroTitle}>{copy.summary}</Text>
        <Text style={styles.heroText}>{copy.description}</Text>
      </Card>

      <SectionLabel title="首版边界" hint="入口与验收保留，完整能力延后" />
      <Card style={styles.listCard}>
        {copy.details.map((detail) => (
          <Text key={detail} style={styles.detailText}>
            · {detail}
          </Text>
        ))}
      </Card>

      <SectionLabel title="Feature flag" hint="demo / test 开，生产关" />
      <Card style={styles.flagCard}>
        <View style={styles.flagHead}>
          <Text style={styles.flagTitle}>当前环境 flag 状态</Text>
          <Badge label={copy.flagEnabled ? '已开启' : '已关闭'} tone={copy.flagEnabled ? 'amber' : 'neutral'} />
        </View>
        <Text style={styles.flagText}>{copy.flagText}</Text>
        <Text style={styles.flagMeta}>
          服务端通过 FEATURE_MEMORY / FEATURE_CUSTOM_AGENTS 控制，并由 GET /api/v1/config 下发；客户端不写死开关。
        </Text>
      </Card>

      <Card style={styles.gateCard}>
        <Text style={styles.gateTitle}>上线硬门槛</Text>
        <Text style={styles.gateText}>{copy.gateNote}</Text>
        <Text style={styles.gateText}>
          首版不交付 P1 完整能力：不创建记忆、不提供工具 / 知识库；关闭 flag 时 P0（人设 / 外观 / 快捷指令）与现有对话主线不受影响。
        </Text>
      </Card>

      <View style={styles.actions}>
        <Button
          title="返回个性化"
          variant="secondary"
          onPress={controller.closePersonalizationPage}
          style={styles.flex}
        />
        <Button title="知道了" onPress={controller.closePersonalizationPage} style={styles.flex} />
      </View>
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
    title: { fontSize: fs(22), fontWeight: '700', color: t.text.primary },
    heroCard: { backgroundColor: t.status.warningSoft, borderColor: t.border.default, gap: spacing.xs },
    heroBadge: { fontSize: fs(11), fontWeight: '700', color: t.status.warning },
    heroTitle: { fontSize: fs(17), fontWeight: '700', color: t.text.primary, lineHeight: fs(24) },
    heroText: { fontSize: fs(13), color: t.text.secondary, lineHeight: fs(20) },
    listCard: { gap: spacing.xs },
    detailText: { fontSize: fs(12), color: t.text.secondary, lineHeight: fs(19) },
    flagCard: { backgroundColor: t.bg.subtle },
    flagHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    flagTitle: { fontSize: fs(13), fontWeight: '700', color: t.text.primary },
    flagText: { fontSize: fs(12), color: t.text.secondary, lineHeight: fs(18) },
    flagMeta: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(16) },
    gateCard: { backgroundColor: t.bg.subtle },
    gateTitle: { fontSize: fs(13), fontWeight: '700', color: t.text.primary },
    gateText: { fontSize: fs(12), color: t.text.tertiary, lineHeight: fs(18) },
    actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs, flexWrap: 'wrap' },
  });
}
