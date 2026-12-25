import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BUILTIN_MODELS, QUOTA_PLANS, getProviderPreset } from '@yai/shared';
import type { AppController } from '../hooks/useAppController';
import { hostFromBaseUrl } from '../core/models';
import { quotaPercent, quotaPlanName, quotaStateLabel, quotaSummaryLabel } from '../core/quota';
import { radius, spacing, useTheme, useThemedStyles, type ThemeTokens } from '../theme';
import { Badge, Button, Card, EmptyHint, ProgressBar, Screen, SectionLabel } from '../components/ui';

export function ModelsScreen({ controller }: { controller: AppController }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { state, auth, streaming } = controller;
  const quota = state.quota;
  const plan = quota?.plan ?? auth?.user.plan ?? 'free';
  const percent = quotaPercent(quota);
  const currentKey = `${state.currentModel.source}:${state.currentModel.id}`;
  const quotaTone = quota?.state === 'exhausted' ? 'danger' : quota?.state === 'low' ? 'amber' : 'primary';

  return (
    <Screen contentStyle={styles.content}>
      <View style={styles.head}>
        <Text style={styles.eyebrow}>MODELS</Text>
        <Text style={styles.title}>模型</Text>
        <Text style={styles.subtitle}>内置模型保底，自有模型给上限。模型为全局选择，切换后旧消息保留原标注。</Text>
      </View>

      <Card>
        <View style={styles.quotaTop}>
          <Text style={styles.quotaLabel}>内置额度</Text>
          <Badge label={quotaPlanName(plan)} tone={plan === 'pro' ? 'amber' : 'neutral'} />
        </View>
        {quota ? (
          <>
            <View style={styles.quotaNumRow}>
              <Text style={styles.quotaPercent}>{percent}%</Text>
              <Text style={styles.quotaDetail}>{quotaSummaryLabel(quota)}</Text>
            </View>
            <ProgressBar percent={percent} tone={quotaTone} />
            <Text style={styles.quotaState}>
              {quotaStateLabel(quota.state)}
              {quota.state === 'low' ? '：仅剩 ≤20%，请留意预估确认。' : quota.state === 'exhausted' ? '：发送前将阻断内置模型请求。' : '。'}
            </Text>
          </>
        ) : (
          <>
            <Text style={styles.quotaDetail}>{auth ? '正在同步额度…' : '登录后查看免费额度与消耗进度'}</Text>
            <ProgressBar percent={0} />
            {!auth ? (
              <Button
                title="登录 / 注册"
                variant="secondary"
                size="sm"
                onPress={() => controller.openLogin('登录后查看额度、同步会话与升级 Pro')}
              />
            ) : null}
          </>
        )}
        <Pressable style={styles.upgradeLink} onPress={() => controller.openSheet({ type: 'upgrade' })}>
          <Text style={styles.upgradeLinkText}>
            升级 Pro，获得 {QUOTA_PLANS.pro.monthlyPoints.toLocaleString()} 点 / 月（¥{QUOTA_PLANS.pro.priceCnyMonthly}/月）›
          </Text>
        </Pressable>
      </Card>

      <SectionLabel title="内置模型" hint="ZERO CONFIG · 扣平台额度" />
      {BUILTIN_MODELS.map((model) => {
        const active = currentKey === `builtin:${model.id}`;
        return (
          <Pressable
            key={model.id}
            style={[styles.modelCard, active && styles.modelCardActive]}
            onPress={() => controller.selectModel({ source: 'builtin', id: model.id })}
            disabled={streaming}
          >
            <View style={styles.modelHead}>
              <View style={styles.modelTitleRow}>
                <View style={[styles.orb, model.id === 'builtin-deep' ? styles.orbTeal : styles.orbAmber]} />
                <View style={styles.flex}>
                  <Text style={styles.modelName}>{model.name}</Text>
                  <Text style={styles.modelDesc}>{model.description}</Text>
                </View>
              </View>
              <Badge label={active ? '✓ 当前' : model.badge} tone={active ? 'primary' : 'amber'} />
            </View>
            <View style={styles.modelMetaRow}>
              <Text style={styles.modelMeta}>{model.contextLabel}</Text>
              <Text style={styles.modelMeta}>约 {model.estimate.min}–{model.estimate.max} 点 / 次</Text>
              <Text style={styles.modelMeta}>数据去向：YAI 云</Text>
            </View>
          </Pressable>
        );
      })}

      <SectionLabel title="我的模型" hint={`${state.customModels.length} 个 · BYOK 不扣平台额度`} />
      {state.customModels.length === 0 ? (
        <View style={styles.emptyWrap}>
          <EmptyHint text="还没有自有模型。添加一个 Key，或接上本地 Ollama；密钥只保存在本机 Keychain / Keystore。" />
        </View>
      ) : (
        state.customModels.map((model) => {
          const active = currentKey === `${model.source}:${model.id}`;
          const preset = getProviderPreset(model.providerId);
          const local = model.source === 'local';
          return (
            <View key={model.id} style={[styles.modelCard, active && styles.modelCardActive]}>
              <Pressable
                style={styles.modelMain}
                onPress={() => controller.selectModel({ source: model.source, id: model.id })}
                disabled={streaming}
              >
                <View style={styles.modelHead}>
                  <View style={styles.modelTitleRow}>
                    <View style={[styles.orb, local ? styles.orbGreen : styles.orbBlue]} />
                    <View style={styles.flex}>
                      <Text style={styles.modelName}>{model.name}</Text>
                      <Text style={styles.modelDesc}>
                        {preset.label} · {model.model}
                      </Text>
                    </View>
                  </View>
                  <Badge label={active ? '✓ 当前' : local ? '本地 · 已连接' : '已连接'} tone={active ? 'primary' : local ? 'blue' : 'neutral'} />
                </View>
                <View style={styles.modelMetaRow}>
                  <Text style={styles.modelMeta}>
                    {local ? `本机 / 局域网 · ${hostFromBaseUrl(model.baseUrl)}` : `直连 ${hostFromBaseUrl(model.baseUrl)}`}
                  </Text>
                  <Text style={styles.modelMeta}>{local ? '不扣平台额度 · 数据不出局域网' : '不扣平台额度 · 对话仅存本机'}</Text>
                </View>
              </Pressable>
              <Pressable
                style={styles.deleteButton}
                onPress={() => controller.deleteCustomModel(model.id)}
                accessibilityLabel={`删除 ${model.name}`}
              >
                <Text style={styles.deleteText}>删除</Text>
              </Pressable>
            </View>
          );
        })
      )}

      <Pressable style={styles.addCard} onPress={() => controller.openConfig()}>
        <View style={styles.addIcon}>
          <Text style={styles.addIconText}>＋</Text>
        </View>
        <View style={styles.flex}>
          <Text style={styles.addTitle}>添加自有模型</Text>
          <Text style={styles.addSub}>OpenAI / Anthropic / DeepSeek / Ollama / 兼容端点（≤4 步完成）</Text>
        </View>
        <Text style={styles.chevron}>›</Text>
      </Pressable>

      <View style={styles.byokBand}>
        <Text style={styles.byokTitle}>BYOK 永远免费</Text>
        <Text style={styles.byokText}>
          密钥只保存在本机 Keychain / Keystore，不进入服务端请求、日志、导出包、分享快照或云同步；删除模型会同步删除本机密钥。默认不用于训练。
        </Text>
      </View>
    </Screen>
  );
}

function createStyles(t: ThemeTokens, fs: (n: number) => number) {
  return StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: spacing.sm },
  head: { gap: 4, marginBottom: spacing.xs },
  eyebrow: { fontSize: fs(11), letterSpacing: 1.2, color: t.accent.primary, fontWeight: '700' },
  title: { fontSize: fs(26), fontWeight: '700', color: t.text.primary },
  subtitle: { fontSize: fs(13), color: t.text.tertiary, lineHeight: fs(19) },
  quotaTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  quotaLabel: { fontSize: fs(13), fontWeight: '700', color: t.text.primary },
  quotaNumRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  quotaPercent: { fontSize: fs(28), fontWeight: '700', color: t.text.primary },
  quotaDetail: { fontSize: fs(12), color: t.text.tertiary },
  quotaState: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(16) },
  upgradeLink: { paddingVertical: 4 },
  upgradeLinkText: { fontSize: fs(12), color: t.accent.primary, fontWeight: '600' },
  modelCard: {
    backgroundColor: t.bg.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: t.border.default,
    padding: spacing.md,
    gap: 8,
  },
  modelCardActive: { borderColor: t.accent.primary, backgroundColor: t.accent.soft },
  modelMain: { gap: 8 },
  modelHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  modelTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  orb: { width: 24, height: 24, borderRadius: 8 },
  orbAmber: { backgroundColor: t.status.warning },
  orbTeal: { backgroundColor: t.accent.primary },
  orbGreen: { backgroundColor: t.status.success },
  orbBlue: { backgroundColor: t.status.info },
  modelName: { fontSize: fs(14), fontWeight: '700', color: t.text.primary },
  modelDesc: { fontSize: fs(12), color: t.text.tertiary, marginTop: 1 },
  modelMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  modelMeta: { fontSize: fs(11), color: t.text.tertiary },
  deleteButton: {
    alignSelf: 'flex-end',
    borderWidth: 1,
    borderColor: t.status.danger,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  deleteText: { fontSize: fs(11), color: t.status.danger, fontWeight: '600' },
  emptyWrap: { paddingVertical: spacing.sm },
  addCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: t.bg.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: t.accent.primary,
    padding: spacing.md,
    marginTop: spacing.xs,
  },
  addIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: t.accent.soft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addIconText: { fontSize: fs(18), color: t.accent.primary, fontWeight: '700' },
  addTitle: { fontSize: fs(14), fontWeight: '700', color: t.text.primary },
  addSub: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(16) },
  chevron: { fontSize: fs(18), color: t.accent.primary },
  byokBand: {
    backgroundColor: t.bg.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: t.border.default,
    padding: spacing.md,
    gap: 4,
    marginTop: spacing.sm,
  },
  byokTitle: { fontSize: fs(13), fontWeight: '700', color: t.accent.primary },
  byokText: { fontSize: fs(12), color: t.text.tertiary, lineHeight: fs(18) },
  });
}
