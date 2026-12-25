import { Pressable, StyleSheet, Text, View } from 'react-native';
import { getProviderPreset } from '@yai/shared';
import type { AppController } from '../hooks/useAppController';
import { builtinContextText, dataDestinationText, hostFromBaseUrl, resolveModel } from '../core/models';
import { quotaPercent, quotaPlanName } from '../core/quota';
import { radius, spacing, useBrandCoverStyles, type BrandCoverTokens } from '../theme';
import { Badge, Button, Screen } from '../components/ui';

export function LaunchScreen({ controller }: { controller: AppController }) {
  const styles = useBrandCoverStyles(createStyles);
  const { state, auth } = controller;
  const resolved = resolveModel(state, state.currentModel);
  const meta = resolved.meta;
  const percent = quotaPercent(state.quota);

  let metaLine = '';
  let noteLine = '';
  if (resolved.source === 'builtin') {
    const guestRemaining = controller.guestSession?.remainingChats ?? 1;
    metaLine = `${
      auth
        ? `免费额度剩余 ${percent}%`
        : guestRemaining > 0
          ? '游客可体验 1 次内置通用对话'
          : '游客体验已用完 · 登录后继续'
    } · ${builtinContextText(resolved.builtinId ?? 'builtin-fast')}`;
    noteLine = '内置模型 · 零配置 · 数据发往 YAI 云';
  } else if (meta) {
    const preset = getProviderPreset(meta.providerId);
    if (resolved.source === 'local') {
      metaLine = `本地 · ${meta.model || preset.label}`;
      noteLine = `数据去向：本机 / 局域网（${hostFromBaseUrl(meta.baseUrl)}）· 不扣平台额度`;
    } else {
      metaLine = `${preset.label} · ${meta.model}`;
      noteLine = `自有模型 · 直连 ${hostFromBaseUrl(meta.baseUrl)} · 不扣平台额度`;
    }
  }

  const accountLabel = auth
    ? `${auth.user.phone ?? auth.user.email ?? '已登录账号'} · ${quotaPlanName(state.quota?.plan ?? auth.user.plan)}`
    : '游客体验 · 登录 / 注册（保存历史、升级 Pro）';

  return (
    <Screen dark contentStyle={styles.content}>
      <View style={styles.topRow}>
        <View style={styles.wordmark}>
          <View style={styles.mark}>
            <Text style={styles.markText}>Y</Text>
          </View>
          <Text style={styles.wordmarkText}>YAI-Agent</Text>
        </View>
        <View style={styles.topRight}>
          <Badge label="MVP · 1.1" tone="primary" />
          <Pressable
            style={styles.personalizeButton}
            onPress={() => controller.openPersonalization('hub')}
            accessibilityRole="button"
            accessibilityLabel="打开个性化"
          >
            <Text style={styles.personalizeButtonText}>个性化</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.hero}>
        <Text style={styles.eyebrow}>YOUR PERSONAL AGENT</Text>
        <Text style={styles.title}>把一件事，{'\n'}交给它完成。</Text>
        <Text style={styles.subtitle}>内置模型开箱即用，也可以带上你自己的模型。密钥只留在本机。</Text>
      </View>

      <View style={styles.modelCard}>
        <View style={styles.modelCardHead}>
          <Text style={styles.modelCardLabel}>当前模型</Text>
          <Pressable onPress={() => controller.openSheet({ type: 'model', returnTo: 'launch' })}>
            <Text style={styles.link}>更换 ›</Text>
          </Pressable>
        </View>
        <Pressable
          style={styles.modelButton}
          onPress={() => controller.openSheet({ type: 'model', returnTo: 'launch' })}
          accessibilityRole="button"
        >
          <View style={[styles.orb, resolved.source === 'builtin' ? styles.orbAmber : resolved.source === 'local' ? styles.orbGreen : styles.orbBlue]} />
          <View style={styles.flex}>
            <Text style={styles.modelName}>{resolved.name}</Text>
            <Text style={styles.modelMeta}>{metaLine}</Text>
          </View>
          <Text style={styles.chevron}>⌄</Text>
        </Pressable>
        <View style={styles.modelFoot}>
          <View style={styles.dot} />
          <Text style={styles.modelFootText}>{noteLine}</Text>
        </View>
        <Text style={styles.destination}>{dataDestinationText(state, state.currentModel)}</Text>
      </View>

      <View style={styles.actions}>
        <Button title="开始对话 →" variant="light" onPress={() => controller.navigate('chat')} />
        <Button title="使用自有模型 / 配置" variant="lightGhost" onPress={() => controller.openConfig()} />
      </View>

      <Pressable
        style={styles.accountRow}
        onPress={() => (auth ? controller.navigate('me') : controller.openLogin())}
      >
        <Text style={styles.accountText}>{accountLabel}</Text>
        <Text style={styles.accountArrow}>›</Text>
      </Pressable>

      <View style={styles.trust}>
        <Text style={styles.trustItem}>密钥只在本机</Text>
        <Text style={styles.trustDot}>·</Text>
        <Text style={styles.trustItem}>BYOK 永久免费</Text>
        <Text style={styles.trustDot}>·</Text>
        <Text style={styles.trustItem}>默认不用于训练</Text>
        <Text style={styles.trustDot}>·</Text>
        <Pressable onPress={() => controller.openPersonalization('persona')} accessibilityRole="button">
          <Text style={styles.trustLink}>设置人设 ›</Text>
        </Pressable>
      </View>

      <Text style={styles.footer}>
        内置模型请求发往 YAI 云并扣平台额度；自有 / 本地模型由设备直连服务商或本机，不扣平台额度。
        {'\n'}游客可体验 1 次内置通用对话；保存 / 同步历史、研究 / 文档助手、自有模型与购买 Pro 需验证码登录。
      </Text>
    </Screen>
  );
}

function createStyles(cover: BrandCoverTokens, fs: (n: number) => number) {
  return StyleSheet.create({
  flex: { flex: 1 },
  content: { justifyContent: 'space-between', gap: spacing.lg, paddingBottom: 28 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  wordmark: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' },
  personalizeButton: {
    borderWidth: 1,
    borderColor: cover.border,
    backgroundColor: cover.surface,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  personalizeButtonText: { fontSize: fs(12), color: cover.text, fontWeight: '700' },
  mark: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: cover.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markText: { color: cover.onAccent, fontWeight: '800', fontSize: fs(15) },
  wordmarkText: { color: cover.text, fontWeight: '700', fontSize: fs(16) },
  hero: { gap: 10, marginTop: spacing.lg },
  eyebrow: { fontSize: fs(11), letterSpacing: 1.6, color: cover.eyebrow, fontWeight: '700' },
  title: { fontSize: fs(34), fontWeight: '700', color: cover.text, lineHeight: fs(42) },
  subtitle: { fontSize: fs(14), color: cover.textSecondary, lineHeight: fs(21) },
  modelCard: {
    backgroundColor: cover.surface,
    borderRadius: 20,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: cover.border,
    gap: 10,
  },
  modelCardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  modelCardLabel: { fontSize: fs(12), color: cover.textMuted },
  link: { fontSize: fs(12), color: cover.text, fontWeight: '600' },
  modelButton: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  orb: { width: 34, height: 34, borderRadius: 12 },
  orbAmber: { backgroundColor: cover.orbAmber },
  orbGreen: { backgroundColor: cover.orbGreen },
  orbBlue: { backgroundColor: cover.orbBlue },
  modelName: { fontSize: fs(18), fontWeight: '700', color: cover.text },
  modelMeta: { fontSize: fs(12), color: cover.textSecondary, marginTop: 2 },
  chevron: { fontSize: fs(18), color: cover.textSecondary },
  modelFoot: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: cover.accent },
  modelFootText: { fontSize: fs(12), color: cover.textSecondary },
  destination: { fontSize: fs(11), color: cover.textMuted, lineHeight: fs(16) },
  actions: { gap: spacing.sm },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: cover.border,
    paddingVertical: spacing.md,
  },
  accountText: { fontSize: fs(13), color: cover.textSecondary, flex: 1 },
  accountArrow: { fontSize: fs(18), color: cover.textMuted },
  trust: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, flexWrap: 'wrap' },
  trustItem: { fontSize: fs(12), color: cover.textMuted },
  trustLink: { fontSize: fs(12), color: cover.accent, fontWeight: '700' },
  trustDot: { fontSize: fs(12), color: cover.faint },
  footer: { fontSize: fs(11), color: cover.textMuted, lineHeight: fs(17), textAlign: 'center' },
  });
}
