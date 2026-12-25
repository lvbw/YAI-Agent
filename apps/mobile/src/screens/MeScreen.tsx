import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { QUOTA_PLANS } from '@yai/shared';
import type { AppController } from '../hooks/useAppController';
import { formatDateTime } from '../core/format';
import { entitlementExpiryText } from '../core/iap';
import { dataDestinationShort, dataDestinationText, resolveModel } from '../core/models';
import { historySyncStatusText } from '../core/sync';
import { quotaPercent, quotaPlanName, quotaSummaryLabel } from '../core/quota';
import { appearanceSummary, personaSummary } from '../core/personalization';
import { radius, spacing, useTheme, useThemedStyles, type ThemeTokens } from '../theme';
import { Badge, Button, Card, ProgressBar, Screen, SectionLabel } from '../components/ui';

export function MeScreen({ controller }: { controller: AppController }) {
  const { tokens, appearance } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { state, auth, exporting } = controller;
  const quota = state.quota;
  const plan = quota?.plan ?? auth?.user.plan ?? 'free';
  const percent = quotaPercent(quota);
  const resolved = resolveModel(state, state.currentModel);
  const accountTitle = auth ? auth.user.phone ?? auth.user.email ?? '已登录账号' : '游客模式';
  const accountSub = auth
    ? `${quotaPlanName(plan)} 计划 · 账号已登录，会话与消息支持跨设备同步`
    : '游客模式 · 本地对话仅保存在本机，可体验 1 次内置通用对话';
  const destination = resolved.source === 'builtin' ? '内置模型 · YAI 云' : dataDestinationShort(state, state.currentModel);
  const sync = controller.historySync;
  const syncText = historySyncStatusText(sync, Boolean(auth));
  const syncBusy = sync.status === 'loading';

  return (
    <Screen contentStyle={styles.content}>
      <View style={styles.headRow}>
        <View style={styles.head}>
          <Text style={styles.eyebrow}>ACCOUNT</Text>
          <Text style={styles.title}>我的</Text>
          <Text style={styles.subtitle}>额度、数据去向、导出 / 删除与账号登录。</Text>
        </View>
        <Pressable style={styles.launchButton} onPress={() => controller.navigate('launch')}>
          <Text style={styles.launchButtonText}>启动页 ›</Text>
        </Pressable>
      </View>

      <Card>
        <View style={styles.profileRow}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>Y</Text>
          </View>
          <View style={styles.flex}>
            <Text style={styles.profileTitle}>{accountTitle}</Text>
            <Text style={styles.profileSub}>{accountSub}</Text>
          </View>
          <Badge label={quotaPlanName(plan)} tone={plan === 'pro' ? 'amber' : 'neutral'} />
        </View>
        <View style={styles.profileActions}>
          {auth ? (
            <Button title="退出登录" variant="secondary" size="sm" onPress={() => void controller.logout()} style={styles.flex} />
          ) : (
            <Button
              title="登录 / 注册（验证码）"
              variant="secondary"
              size="sm"
              onPress={() => controller.openLogin('登录后可同步历史、切换自有模型与升级 Pro')}
              style={styles.flex}
            />
          )}
        </View>
      </Card>

      <Pressable
        style={styles.personalizationCard}
        onPress={() => controller.openPersonalization('hub')}
        accessibilityRole="button"
        accessibilityLabel="打开个性化"
      >
        <View style={styles.personalizationHead}>
          <View style={styles.flex}>
            <Text style={styles.planLabel}>个性化</Text>
            <Text style={styles.personalizationTitle}>人设、外观与快捷指令</Text>
          </View>
          <Text style={styles.rowValue}>管理 ›</Text>
        </View>
        <Text style={styles.personalizationLine}>人设：{personaSummary(state.persona)}</Text>
        <Text style={styles.personalizationLine}>外观：{appearanceSummary(appearance)}（仅本机）</Text>
        <Text style={styles.personalizationLine}>
          快捷指令：{state.quickCommands.length} / {controller.personalizationLimits.quickCommands} 条
          {auth ? ' · 账号级同步' : ' · 仅本机'}
        </Text>
        <Text style={styles.personalizationHint}>
          P1 记忆与自建智能体「逐步开放」占位；正式 App 不提供「重置演示」。
        </Text>
      </Pressable>

      <Card>
        <View style={styles.planHead}>
          <View>
            <Text style={styles.planLabel}>当前计划</Text>
            <Text style={styles.planName}>{quotaPlanName(plan)}</Text>
          </View>
          <Button
            title={plan === 'pro' ? 'Pro 权益' : '升级 Pro'}
            size="sm"
            onPress={() => controller.openSheet({ type: 'upgrade' })}
          />
        </View>
        <Text style={styles.planSub}>
          内置额度：{quota ? quotaSummaryLabel(quota) : auth ? '正在同步…' : '登录后查看'} · BYOK 不限量、不扣平台额度
        </Text>
        {plan === 'pro' && controller.subscription?.active ? (
          <Text style={styles.planSub}>{entitlementExpiryText(controller.subscription)} · 到期后自动恢复 Free</Text>
        ) : null}
        {quota ? <ProgressBar percent={percent} tone={quota.state === 'exhausted' ? 'danger' : quota.state === 'low' ? 'amber' : 'primary'} /> : null}
        {auth ? (
          <View style={styles.profileActions}>
            <Button
              title="恢复购买"
              variant="secondary"
              size="sm"
              loading={controller.subscriptionBusy}
              disabled={controller.subscriptionBusy}
              onPress={() => controller.restorePurchases()}
              style={styles.flex}
            />
          </View>
        ) : null}
        <Text style={styles.planHint}>
          Free {QUOTA_PLANS.free.monthlyPoints} 点/月；Pro {QUOTA_PLANS.pro.monthlyPoints.toLocaleString()} 点/月（¥{QUOTA_PLANS.pro.priceCnyMonthly}/月，年付 ¥{QUOTA_PLANS.pro.priceCnyYearly}）。
        </Text>
      </Card>

      <SectionLabel title="账号数据" hint="SYNC & LEDGER" />
      <View style={styles.listCard}>
        <Pressable
          style={styles.listRow}
          onPress={() => {
            if (auth) controller.syncHistory();
            else controller.openLogin('登录后拉取并合并其他设备的会话历史');
          }}
          disabled={syncBusy}
        >
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>跨设备历史</Text>
            <Text style={[styles.rowSub, sync.status === 'error' && styles.errorText]}>{syncText}</Text>
            {sync.lastSyncedAt && sync.status !== 'loading' ? (
              <Text style={styles.rowSub}>上次同步：{formatDateTime(sync.lastSyncedAt)}</Text>
            ) : null}
          </View>
          <View style={styles.rowAction}>
            {syncBusy ? (
              <ActivityIndicator size="small" color={tokens.accent.primary} />
            ) : (
              <Text style={styles.rowValue}>{auth ? '同步' : '登录'}</Text>
            )}
          </View>
        </Pressable>
        <View style={styles.divider} />
        <Pressable style={styles.listRow} onPress={() => controller.openAccountPage('ledger')}>
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>额度流水</Text>
            <Text style={styles.rowSub}>发送前预估、完成实扣、停止 / 失败与套餐调整记录（支持分页加载）</Text>
          </View>
          <Text style={styles.rowValue}>查看 ›</Text>
        </Pressable>
        <View style={styles.divider} />
        <Pressable style={styles.listRow} onPress={() => controller.openAccountPage('shares')}>
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>我的分享</Text>
            <Text style={styles.rowSub}>管理整段对话 / 单条消息的只读分享链接，复制、打开或撤销（撤销后立即失效）</Text>
          </View>
          <Text style={styles.rowValue}>查看 ›</Text>
        </Pressable>
      </View>

      <SectionLabel title="数据与隐私" hint="TRUST" />
      <View style={styles.listCard}>
        <Pressable
          style={styles.listRow}
          onPress={() => controller.showToast(`当前请求去向：${dataDestinationText(state, state.currentModel)}`)}
        >
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>当前数据去向</Text>
            <Text style={styles.rowSub}>{destination}</Text>
          </View>
          <Text style={styles.rowValue}>查看</Text>
        </Pressable>
        <View style={styles.divider} />
        <Pressable style={styles.listRow} onPress={() => void controller.exportAllData()} disabled={exporting}>
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>导出我的数据</Text>
            <Text style={styles.rowSub}>
              {exporting ? '正在生成导出包…' : '对话、模型元数据、人设、快捷指令、外观与产物（JSON；永不包含明文 Key）'}
            </Text>
          </View>
          <Text style={styles.rowValue}>{exporting ? '…' : '导出'}</Text>
        </Pressable>
        <View style={styles.divider} />
        <Pressable style={styles.listRow} onPress={controller.askDeleteAllData}>
          <View style={styles.flex}>
            <Text style={[styles.rowTitle, styles.danger]}>删除全部本地数据</Text>
            <Text style={styles.rowSub}>清除对话、模型配置、个性化设置、外观、本机密钥与登录令牌（二次确认，不可恢复）</Text>
          </View>
          <Text style={[styles.rowValue, styles.danger]}>删除</Text>
        </Pressable>
      </View>

      <Card style={styles.privacyCard}>
        <Text style={styles.privacyTitle}>隐私承诺</Text>
        <Text style={styles.privacyText}>· 内置模型：请求发往 YAI 云并扣平台额度；自有模型：设备直连服务商，不经过 YAI 服务端。</Text>
        <Text style={styles.privacyText}>· 本地模型（Ollama）：请求仅发往本机 / 局域网，不出局域网、不扣平台额度。</Text>
        <Text style={styles.privacyText}>· 密钥只保存在本机 Keychain / Keystore；不进入日志、导出包、分享快照或云同步；不提供查看已保存明文 Key 的入口。</Text>
        <Text style={styles.privacyText}>· 默认不用于训练；可随时导出或删除全部本地数据。</Text>
      </Card>

      <Card style={styles.aboutCard}>
        <Text style={styles.aboutTitle}>YAI-Agent v1.1</Text>
        <Text style={styles.aboutText}>移动优先 · 内置两档模型 + 自带模型直连（BYOK）· 服务端接口：{controller.apiBaseUrl}</Text>
        <Text style={styles.aboutText}>
          已接入验证码登录、游客 1 次内置通用对话、会话 / 消息同步、上传与文档问答、研究产物导出，以及应用内购买（IAP）收据校验、恢复购买与 Pro 额度更新。
          {controller.iapMode === 'mock'
            ? ' 当前为模拟购买模式（不产生真实扣费）；真实商店购买待凭据与真机接入。'
            : ' 真实购买需在真机接入应用商店 SDK。'}
        </Text>
      </Card>
    </Screen>
  );
}

function createStyles(t: ThemeTokens, fs: (n: number) => number) {
  return StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: spacing.sm },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.xs },
  head: { gap: 4, flex: 1 },
  launchButton: {
    borderWidth: 1,
    borderColor: t.border.default,
    backgroundColor: t.bg.surface,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  launchButtonText: { fontSize: fs(11), color: t.accent.primary, fontWeight: '600' },
  eyebrow: { fontSize: fs(11), letterSpacing: 1.2, color: t.accent.primary, fontWeight: '700' },
  title: { fontSize: fs(26), fontWeight: '700', color: t.text.primary },
  subtitle: { fontSize: fs(13), color: t.text.tertiary, lineHeight: fs(19) },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: t.accent.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: t.accent.onAccent, fontSize: fs(18), fontWeight: '700' },
  profileTitle: { fontSize: fs(15), fontWeight: '700', color: t.text.primary },
  profileSub: { fontSize: fs(12), color: t.text.tertiary, marginTop: 2, lineHeight: fs(17) },
  profileActions: { flexDirection: 'row', gap: spacing.sm },
  personalizationCard: {
    backgroundColor: t.bg.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: t.border.default,
    padding: spacing.lg,
    gap: 4,
  },
  personalizationHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: 2 },
  personalizationTitle: { fontSize: fs(15), fontWeight: '700', color: t.text.primary },
  personalizationLine: { fontSize: fs(12), color: t.text.secondary, lineHeight: fs(18) },
  personalizationHint: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(16), marginTop: 2 },
  planHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  planLabel: { fontSize: fs(11), color: t.text.tertiary },
  planName: { fontSize: fs(18), fontWeight: '700', color: t.text.primary },
  planSub: { fontSize: fs(12), color: t.text.tertiary, lineHeight: fs(18) },
  planHint: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(16) },
  listCard: {
    backgroundColor: t.bg.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: t.border.default,
    overflow: 'hidden',
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  divider: { height: 1, backgroundColor: t.border.default },
  rowTitle: { fontSize: fs(14), fontWeight: '600', color: t.text.primary },
  rowSub: { fontSize: fs(11), color: t.text.tertiary, marginTop: 2, lineHeight: fs(16) },
  rowValue: { fontSize: fs(12), color: t.accent.primary, fontWeight: '600' },
  rowAction: { minWidth: 36, alignItems: 'flex-end' },
  errorText: { color: t.status.danger },
  danger: { color: t.status.danger },
  privacyCard: { marginTop: spacing.sm },
  privacyTitle: { fontSize: fs(13), fontWeight: '700', color: t.text.primary },
  privacyText: { fontSize: fs(12), color: t.text.tertiary, lineHeight: fs(18) },
  aboutCard: { marginTop: spacing.xs },
  aboutTitle: { fontSize: fs(13), fontWeight: '700', color: t.text.primary },
  aboutText: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(17) },
  });
}
