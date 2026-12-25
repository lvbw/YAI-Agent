import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  AGENTS,
  BUILTIN_MODELS,
  PRO_PRODUCT_IDS,
  QUOTA_PLANS,
  getAgent,
  getProviderPreset,
  type Artifact,
  type QuickCommand,
  type Source,
} from '@yai/shared';
import type { AppController } from '../hooks/useAppController';
import { formatRelativeTime } from '../core/format';
import {
  QUICK_COMMAND_INSERT_NOTE,
  filterQuickCommandsForAgent,
  quickCommandScopeLabel,
} from '../core/personalization';
import { entitlementExpiryText } from '../core/iap';
import { historySyncStatusText } from '../core/sync';
import { getCurrentSession } from '../core/state';
import { formatEstimate, quotaPlanName } from '../core/quota';
import { radius, spacing, useTheme, useThemedStyles, type ThemeTokens } from '../theme';
import { Badge, Button, Card, EmptyHint, Sheet } from './ui';
import { MarkdownText } from './MarkdownText';

export function ModelPickerSheet({ controller }: { controller: AppController }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { state, sheet } = controller;
  const visible = sheet?.type === 'model';
  const currentKey = `${state.currentModel.source}:${state.currentModel.id}`;
  return (
    <Sheet visible={visible} title="选择模型" onClose={controller.closeSheet}>
      <Text style={styles.sheetSection}>内置模型 · 零配置</Text>
      {BUILTIN_MODELS.map((model) => {
        const active = currentKey === `builtin:${model.id}`;
        return (
          <Pressable
            key={model.id}
            style={[styles.option, active && styles.optionActive]}
            onPress={() => controller.selectModel({ source: 'builtin', id: model.id })}
          >
            <View style={[styles.orb, model.id === 'builtin-deep' && styles.orbTeal]} />
            <View style={styles.flex}>
              <Text style={styles.optionTitle}>{model.name}</Text>
              <Text style={styles.optionSub}>
                {model.description} · 约 {model.estimate.min}–{model.estimate.max} 点 / 次
              </Text>
            </View>
            {active ? <Text style={styles.check}>✓ 当前</Text> : null}
          </Pressable>
        );
      })}

      <Text style={styles.sheetSection}>我的模型 · BYOK</Text>
      {state.customModels.length > 0 ? (
        state.customModels.map((model) => {
          const active = currentKey === `${model.source}:${model.id}`;
          const preset = getProviderPreset(model.providerId);
          return (
            <Pressable
              key={model.id}
              style={[styles.option, active && styles.optionActive]}
              onPress={() => controller.selectModel({ source: model.source, id: model.id })}
            >
              <View style={[styles.orb, model.source === 'local' ? styles.orbGreen : styles.orbBlue]} />
              <View style={styles.flex}>
                <Text style={styles.optionTitle}>{model.name}</Text>
                <Text style={styles.optionSub}>
                  {preset.label} · {model.model} · 不扣平台额度
                </Text>
              </View>
              {active ? <Text style={styles.check}>✓ 当前</Text> : null}
            </Pressable>
          );
        })
      ) : (
        <EmptyHint text="还没有自有模型。配置一个，额度用尽时也不用离开。" />
      )}
      <Button
        title="＋ 配置自有模型"
        variant="secondary"
        onPress={() => {
          controller.closeSheet();
          controller.openConfig();
        }}
        style={styles.mt}
      />
      <View style={styles.noteBox}>
        <Text style={styles.noteText}>BYOK 永久免费；密钥只保存在本机 Keychain / Keystore，不扣平台额度。</Text>
      </View>
    </Sheet>
  );
}

export function AgentPickerSheet({ controller }: { controller: AppController }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const visible = controller.sheet?.type === 'agent';
  return (
    <Sheet visible={visible} title="切换智能体" onClose={controller.closeSheet}>
      {AGENTS.map((agent) => {
        const active = controller.state.currentAgent === agent.id;
        return (
          <Pressable
            key={agent.id}
            style={[styles.option, active && styles.optionActive]}
            onPress={() => controller.selectAgent(agent.id)}
          >
            <View style={[styles.orb, styles.orbTeal]} />
            <View style={styles.flex}>
              <Text style={styles.optionTitle}>{agent.name}</Text>
              <Text style={styles.optionSub}>{agent.description}</Text>
            </View>
            {active ? <Text style={styles.check}>✓ 当前</Text> : null}
          </Pressable>
        );
      })}
      <Button
        title="查看全部智能体"
        variant="secondary"
        onPress={() => {
          controller.closeSheet();
          controller.navigate('agents');
        }}
        style={styles.mt}
      />
    </Sheet>
  );
}

export function QuickCommandSheet({
  controller,
  onPick,
}: {
  controller: AppController;
  onPick: (command: QuickCommand) => void;
}) {
  const styles = useThemedStyles(createStyles);
  const visible = controller.sheet?.type === 'quickCommands';
  const agentId = controller.state.currentAgent;
  const agent = getAgent(agentId);
  const items = filterQuickCommandsForAgent(controller.state.quickCommands, agentId);
  return (
    <Sheet visible={visible} title={`快捷指令 · ${agent.name}`} onClose={controller.closeSheet}>
      <Text style={styles.optionSub}>
        只显示当前智能体可用 + 全部（共 {items.length} 条）。{QUICK_COMMAND_INSERT_NOTE}
      </Text>
      {items.length === 0 ? (
        <View style={styles.emptyBox}>
          <EmptyHint text="当前智能体没有可用模板。可以到「管理快捷指令」新建，或把模板适用范围设为「全部」。" />
        </View>
      ) : (
        items.map((item) => (
          <Pressable
            key={item.id}
            style={styles.option}
            onPress={() => onPick(item)}
            accessibilityRole="button"
            accessibilityLabel={`插入快捷指令 ${item.title}`}
          >
            <View style={styles.flex}>
              <View style={styles.quickTitleRow}>
                <Text style={styles.optionTitle}>{item.title}</Text>
                <Badge label={quickCommandScopeLabel(item.scope)} tone="blue" />
              </View>
              <Text style={styles.optionSub} numberOfLines={3}>
                {item.content}
              </Text>
            </View>
            <Text style={styles.check}>插入</Text>
          </Pressable>
        ))
      )}
      <Button
        title="管理快捷指令"
        variant="secondary"
        onPress={() => {
          controller.closeSheet();
          controller.openPersonalization('quickCommands');
        }}
        style={styles.mt}
      />
      <View style={styles.noteBox}>
        <Text style={styles.noteText}>
          点击模板只插入输入框，不自动发送；空输入直接填入，非空追加到光标或末尾，不覆盖已有内容。未登录时仅使用本机模板，登录后同步账号模板。
        </Text>
      </View>
    </Sheet>
  );
}

export function UpgradeSheet({ controller }: { controller: AppController }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const visible = controller.sheet?.type === 'upgrade';
  const pro = QUOTA_PLANS.pro;
  const plan = controller.state.quota?.plan ?? controller.auth?.user.plan ?? 'free';
  const isPro = plan === 'pro';
  const entitlement = controller.subscription;
  const expiryText = entitlementExpiryText(entitlement);
  const busy = controller.subscriptionBusy;
  const mockMode = controller.iapMode === 'mock';
  const features = [
    `${pro.monthlyPoints.toLocaleString()} 额度 / 月（Free ${QUOTA_PLANS.free.monthlyPoints} 点）`,
    '会话云同步与长任务运行',
    '更高并发与优先队列',
    'BYOK 永远免费，不占用平台额度',
  ];
  return (
    <Sheet visible={visible} title={isPro ? 'YAI Pro' : '升级 Pro'} onClose={controller.closeSheet}>
      <Card>
        <Badge label="YAI PRO" tone="amber" />
        {isPro ? (
          <Text style={styles.price}>
            Pro 已生效{expiryText ? <Text style={styles.priceSub}> · {expiryText}</Text> : null}
          </Text>
        ) : (
          <Text style={styles.price}>
            ¥{pro.priceCnyMonthly} <Text style={styles.priceSub}>/ 月 · 年付 ¥{pro.priceCnyYearly}</Text>
          </Text>
        )}
        <Text style={styles.optionSub}>
          {isPro
            ? `当前已享受 ${pro.monthlyPoints.toLocaleString()} 点 / 月；到期后自动恢复 Free 额度。`
            : '更高内置额度；自有模型（BYOK）始终免费。'}
        </Text>
        {features.map((feature) => (
          <Text key={feature} style={styles.feature}>
            ✓ {feature}
          </Text>
        ))}
      </Card>

      {controller.auth ? (
        <>
          <View style={styles.actionRow}>
            <Button
              title={mockMode ? '模拟购买 · 月付' : `升级 Pro · 月付 ¥${pro.priceCnyMonthly}`}
              loading={busy}
              disabled={busy}
              onPress={() => controller.purchasePro(PRO_PRODUCT_IDS.monthly)}
              style={styles.flex}
            />
            <Button
              title={mockMode ? '模拟购买 · 年付' : `升级 Pro · 年付 ¥${pro.priceCnyYearly}`}
              variant="secondary"
              loading={busy}
              disabled={busy}
              onPress={() => controller.purchasePro(PRO_PRODUCT_IDS.yearly)}
              style={styles.flex}
            />
          </View>
          <View style={styles.actionRow}>
            <Button
              title="恢复购买"
              variant="secondary"
              size="sm"
              loading={busy}
              disabled={busy}
              onPress={() => controller.restorePurchases()}
              style={styles.flex}
            />
            <Button title="暂不升级" variant="ghost" size="sm" onPress={controller.closeSheet} style={styles.flex} />
          </View>
        </>
      ) : (
        <View style={styles.actionRow}>
          <Button
            title="登录后升级 Pro"
            onPress={() => {
              controller.closeSheet();
              controller.openLogin('登录后升级 Pro（应用内购买，权益与额度同步到账号）');
            }}
            style={styles.flex}
          />
          <Button title="暂不升级" variant="secondary" onPress={controller.closeSheet} style={styles.flex} />
        </View>
      )}

      <View style={styles.noteBox}>
        <Text style={styles.noteText}>
          {mockMode
            ? '当前为本地模拟购买模式（mock_iap 凭据 + 服务端 mock 收据校验），不会产生真实扣费；可验证收据校验、幂等、恢复购买与 Pro 额度更新。真实 App Store / Google Play 购买需真机与商店商品配置后接入。'
            : '真实应用内购买需在真机接入应用商店 SDK 并配置商品；当前构建仅预留调用入口，不会产生扣费。'}
        </Text>
      </View>
    </Sheet>
  );
}

export function QuotaSheet({ controller }: { controller: AppController }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const sheet = controller.sheet;
  const visible = sheet?.type === 'quota';
  const details = sheet?.type === 'quota' ? sheet.details : undefined;
  const quota = controller.state.quota;
  const plan = quota?.plan ?? details?.plan ?? 'free';
  const remaining = details?.remaining ?? quota?.remaining;
  const hasCustom = controller.state.customModels.length > 0;
  return (
    <Sheet visible={visible} title="内置额度不足" onClose={controller.closeSheet}>
      <Text style={styles.quotaTitle}>
        {quota?.state === 'exhausted' || remaining === 0 ? '内置额度已用完' : '内置额度不足'}
      </Text>
      <Text style={styles.optionSub}>
        当前 {quotaPlanName(plan)} 计划的本月内置额度不足以继续调用内置模型。你可以切换到自有模型（不扣平台额度），或升级 Pro 获得更多额度。
      </Text>
      {typeof remaining === 'number' ? (
        <Text style={styles.optionSub}>
          当前剩余 {remaining} 点{details?.estimate ? ` · 本次预估 ${formatEstimate(details.estimate)}` : ''}
        </Text>
      ) : null}
      <View style={styles.actionRow}>
        <Button
          title="使用自有模型"
          onPress={() => {
            controller.closeSheet();
            if (hasCustom) controller.openSheet({ type: 'model' });
            else controller.openConfig();
          }}
          style={styles.flex}
        />
        <Button
          title="升级 Pro"
          variant="secondary"
          onPress={() => controller.openSheet({ type: 'upgrade' })}
          style={styles.flex}
        />
      </View>
      <Button title="稍后再说" variant="ghost" onPress={controller.closeSheet} style={styles.mt} />
    </Sheet>
  );
}

export function SessionSheet({ controller }: { controller: AppController }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const visible = controller.sheet?.type === 'sessions';
  const agentId = controller.state.currentAgent;
  const sessions = controller.state.sessions[agentId];
  const currentId = controller.state.currentSessionId[agentId];
  const agent = getAgent(agentId);
  const now = Date.now();
  const sync = controller.historySync;
  const syncText = historySyncStatusText(sync, Boolean(controller.auth));
  const syncBusy = sync.status === 'loading';
  const currentSession = sessions.find((session) => session.id === currentId);
  const canShare = Boolean(
    currentSession?.messages.some(
      (message) => (message.role === 'user' || message.role === 'assistant') && message.text.trim().length > 0,
    ),
  );
  return (
    <Sheet visible={visible} title={`会话 · ${agent.name}`} onClose={controller.closeSheet}>
      <Button title="＋ 新建会话" variant="secondary" onPress={controller.createNewSession} />
      <View style={[styles.syncBox, sync.status === 'error' && styles.syncBoxError]}>
        <View style={styles.flex}>
          <Text style={styles.syncTitle}>跨设备历史同步</Text>
          <Text style={[styles.optionSub, sync.status === 'error' && styles.syncErrorText]}>{syncText}</Text>
        </View>
        {controller.auth ? (
          syncBusy ? (
            <ActivityIndicator size="small" color={tokens.accent.primary} />
          ) : (
            <Pressable
              onPress={controller.syncHistory}
              style={styles.syncButton}
              accessibilityLabel={sync.status === 'error' ? '重试同步' : '同步云端历史'}
            >
              <Text style={styles.syncButtonText}>{sync.status === 'error' ? '重试' : '同步'}</Text>
            </Pressable>
          )
        ) : (
          <Pressable
            onPress={() => controller.openLogin('登录后拉取并合并其他设备的会话历史')}
            style={styles.syncButton}
          >
            <Text style={styles.syncButtonText}>登录</Text>
          </Pressable>
        )}
      </View>
      <View style={styles.sessionList}>
        {sessions.map((session) => {
          const active = session.id === currentId;
          const lastMessage = [...session.messages].reverse().find((message) => message.role !== 'system');
          return (
            <Pressable
              key={session.id}
              style={[styles.sessionItem, active && styles.optionActive]}
              onPress={() => controller.switchSession(session.id)}
            >
              <View style={styles.flex}>
                <Text style={styles.optionTitle} numberOfLines={1}>
                  {session.title}
                </Text>
                <Text style={styles.optionSub} numberOfLines={1}>
                  {session.messages.length} 条消息 · {formatRelativeTime(session.updatedAt, now)}
                  {session.serverSessionId ? ' · 已同步云端' : ' · 仅本机'}
                  {lastMessage ? ` · ${lastMessage.text.slice(0, 18)}` : ''}
                </Text>
              </View>
              {active ? <Text style={styles.check}>✓ 当前</Text> : null}
            </Pressable>
          );
        })}
      </View>
      <View style={styles.actionRow}>
        <Button
          title="清空当前对话"
          variant="secondary"
          size="sm"
          onPress={controller.askClearCurrentSession}
          style={styles.flex}
        />
        <Button
          title="导出当前对话"
          variant="secondary"
          size="sm"
          onPress={() => {
            controller.closeSheet();
            void controller.exportConversation();
          }}
          style={styles.flex}
        />
      </View>
      <Button
        title={controller.sharing ? '正在生成分享链接…' : '分享当前对话（只读链接）'}
        variant="secondary"
        size="sm"
        loading={controller.sharing}
        disabled={!canShare || controller.sharing}
        onPress={controller.shareCurrentConversation}
        style={styles.mt}
      />
      <View style={styles.noteBox}>
        <Text style={styles.noteText}>
          每个智能体维护独立会话；模型为全局选择，切换模型不会丢失本会话上下文。登录后对话会同步到云端，打开本浮层或在「我的 → 跨设备历史」可按页拉取并合并其他设备的会话与消息（本地自有模型对话与未同步内容保留）。分享支持整段对话或单条消息，并可选择隐藏附件与文档引用；可在「我的 → 我的分享」复制或撤销。
        </Text>
      </View>
    </Sheet>
  );
}

export function ShareSheet({ controller }: { controller: AppController }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const sheet = controller.sheet;
  const visible = sheet?.type === 'share';
  const target = sheet?.type === 'share' ? sheet.target : null;
  const session = getCurrentSession(controller.state);
  const targetMessage =
    target?.kind === 'message'
      ? session.messages.find((message) => message.id === target.messageId)
      : undefined;
  const summary =
    target?.kind === 'message'
      ? `只分享这一条${targetMessage?.role === 'assistant' ? '回答' : '消息'}：${
          (targetMessage?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || '（无文本）'
        }`
      : '分享当前会话的对话文本、模型名称、来源与最近产物（最多 200 条消息，单条 ≤20,000 字）。';

  return (
    <Sheet visible={visible} title="生成只读分享链接" onClose={controller.closeSheet}>
      <View style={styles.noteBox}>
        <Text style={styles.noteText}>{summary}</Text>
      </View>
      <Pressable
        style={[styles.shareToggle, controller.shareHideAttachments && styles.shareToggleActive]}
        onPress={() => controller.setShareHideAttachments(!controller.shareHideAttachments)}
        accessibilityRole="switch"
        accessibilityState={{ checked: controller.shareHideAttachments }}
      >
        <View style={styles.flex}>
          <Text style={styles.optionTitle}>隐藏附件与文档引用</Text>
          <Text style={styles.optionSub}>
            开启后不包含上传文件名、文档页码 / 段落与原文摘录；仅保留对话正文、模型名称、公网来源与产物。
          </Text>
        </View>
        <Text style={styles.check}>{controller.shareHideAttachments ? '✓ 已开启' : '关闭'}</Text>
      </Pressable>
      <View style={styles.noteBox}>
        <Text style={styles.noteText}>
          只读链接公开可访问、不可编辑，可在「我的 → 我的分享」复制、打开或撤销；永不包含 apiKey、请求头或本机配置。
        </Text>
      </View>
      <View style={styles.actionRow}>
        <Button
          title={controller.sharing ? '正在生成分享链接…' : '生成链接并复制'}
          loading={controller.sharing}
          disabled={controller.sharing}
          onPress={controller.confirmShare}
          style={styles.flex}
        />
        <Button title="取消" variant="secondary" onPress={controller.closeSheet} style={styles.flex} />
      </View>
    </Sheet>
  );
}

export function SourceDetailModal({ controller }: { controller: AppController }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const source: Source | null = controller.sourceDetail;
  const [loading, setLoading] = useState(false);
  const [chunkContent, setChunkContent] = useState<string | null>(null);
  const [chunkPage, setChunkPage] = useState<number | null>(null);
  const [chunkParagraph, setChunkParagraph] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setChunkContent(null);
    setChunkPage(null);
    setChunkParagraph(null);
    setError(null);
    if (!source?.attachmentId || !controller.auth) return undefined;
    setLoading(true);
    controller
      .loadDocumentDetail(source.attachmentId)
      .then((detail) => {
        if (cancelled) return;
        const matched =
          detail.chunks.find((chunk) => chunk.id === source.id) ??
          detail.chunks.find(
            (chunk) =>
              (source.page != null && chunk.page === source.page) ||
              (source.paragraph != null && chunk.paragraph === source.paragraph),
          );
        if (matched) {
          setChunkContent(matched.content);
          setChunkPage(matched.page);
          setChunkParagraph(matched.paragraph);
        } else {
          setError('未在该文件中找到对应分块，展示引用原文摘录');
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : '原文加载失败，请重试');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // 仅在选中的引用或登录态变化时重新加载原文
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, controller.auth]);

  const locator = source?.page
    ? `第 ${source.page} 页`
    : source?.paragraph
      ? `段落 ${source.paragraph}`
      : chunkPage
        ? `第 ${chunkPage} 页`
        : chunkParagraph
          ? `段落 ${chunkParagraph}`
          : '';
  return (
    <Modal visible={Boolean(source)} transparent animationType="fade" onRequestClose={controller.closeSourceDetail} statusBarTranslucent>
      <View style={styles.modalRoot}>
        <Pressable style={styles.modalBackdrop} onPress={controller.closeSourceDetail} />
        <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle} numberOfLines={2}>
              {source?.title ?? '引用定位'}
            </Text>
            <Pressable onPress={controller.closeSourceDetail} style={styles.modalClose}>
              <Text style={styles.modalCloseText}>×</Text>
            </Pressable>
          </View>
          {locator ? <Text style={styles.sourceLocator}>定位：{locator}</Text> : null}
          {source?.quote ? (
            <View style={styles.quoteBox}>
              <Text style={styles.quoteLabel}>回答引用摘录</Text>
              <Text style={styles.quoteText}>“{source.quote}”</Text>
            </View>
          ) : null}
          <ScrollView style={styles.modalScroll}>
            {loading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color={tokens.accent.primary} />
                <Text style={styles.optionSub}>正在加载原文分块…</Text>
              </View>
            ) : null}
            {chunkContent ? (
              <>
                <Text style={styles.quoteLabel}>原文分块</Text>
                <Text selectable style={styles.chunkText}>
                  {chunkContent}
                </Text>
              </>
            ) : null}
            {!loading && !chunkContent ? (
              <Text style={styles.optionSub}>
                {error ?? (source?.attachmentId ? '仅展示引用摘录' : '该来源没有关联的本地文件分块，可打开原始链接查看。')}
              </Text>
            ) : null}
          </ScrollView>
          {source?.url ? (
            <Button
              title="打开来源链接"
              variant="secondary"
              size="sm"
              onPress={() => {
                if (source.url) void Linking.openURL(source.url).catch(() => controller.showToast('无法打开链接', 'warn'));
              }}
            />
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

export function ArtifactPreviewModal({ controller }: { controller: AppController }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const artifact: Artifact | null = controller.artifactPreview;
  const [exportingFormat, setExportingFormat] = useState<'md' | 'pdf' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (artifact) setError(null);
  }, [artifact]);

  async function handleExport(format: 'md' | 'pdf') {
    if (!artifact || exportingFormat) return;
    setError(null);
    setExportingFormat(format);
    try {
      const result = await controller.exportArtifactFile(artifact, format);
      controller.showToast(
        result.mode === 'shared' ? `已导出 ${result.fileName}` : `已保存到缓存：${result.fileName}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出失败，请重试');
    } finally {
      setExportingFormat(null);
    }
  }

  return (
    <Modal visible={Boolean(artifact)} transparent animationType="slide" onRequestClose={controller.closeArtifactPreview} statusBarTranslucent>
      <View style={styles.previewRoot}>
        <Pressable style={styles.modalBackdrop} onPress={controller.closeArtifactPreview} />
        <View style={styles.previewCard}>
          <View style={styles.modalHeader}>
            <View style={styles.flex}>
              <Text style={styles.modalTitle}>{artifact?.title ?? '产物预览'}</Text>
              <Text style={styles.optionSub}>
                {artifact?.fileName}
                {artifact?.meta ? ` · ${artifact.meta}` : ''}
              </Text>
            </View>
            <Pressable onPress={controller.closeArtifactPreview} style={styles.modalClose}>
              <Text style={styles.modalCloseText}>×</Text>
            </Pressable>
          </View>
          <ScrollView style={styles.previewScroll}>
            {artifact?.content ? (
              <MarkdownText text={artifact.content} />
            ) : (
              <Text style={styles.optionSub}>产物内容未随消息下发，请使用导出获取完整 Markdown / PDF 文件。</Text>
            )}
          </ScrollView>
          {error ? <Text style={styles.exportError}>{error}</Text> : null}
          <View style={styles.actionRow}>
            <Button
              title="导出 Markdown"
              size="sm"
              loading={exportingFormat === 'md'}
              disabled={exportingFormat !== null}
              onPress={() => void handleExport('md')}
              style={styles.flex}
            />
            <Button
              title="导出 PDF"
              variant="secondary"
              size="sm"
              loading={exportingFormat === 'pdf'}
              disabled={exportingFormat !== null}
              onPress={() => void handleExport('pdf')}
              style={styles.flex}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

function createStyles(t: ThemeTokens, fs: (n: number) => number) {
  return StyleSheet.create({
  flex: { flex: 1 },
  mt: { marginTop: spacing.sm },
  sheetSection: { fontSize: fs(12), fontWeight: '700', color: t.text.tertiary, marginTop: spacing.sm, marginBottom: spacing.xs },
  quickTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap', marginBottom: 2 },
  emptyBox: { paddingVertical: spacing.md },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: t.border.default,
    backgroundColor: t.bg.surface,
    marginBottom: spacing.sm,
  },
  optionActive: { borderColor: t.accent.primary, backgroundColor: t.accent.soft },
  optionTitle: { fontSize: fs(14), fontWeight: '600', color: t.text.primary },
  optionSub: { fontSize: fs(12), color: t.text.tertiary, lineHeight: fs(18) },
  orb: { width: 20, height: 20, borderRadius: 7, backgroundColor: t.status.warning },
  orbTeal: { backgroundColor: t.accent.primary },
  orbBlue: { backgroundColor: t.status.info },
  orbGreen: { backgroundColor: t.status.success },
  check: { fontSize: fs(12), color: t.accent.primary, fontWeight: '700' },
  noteBox: {
    marginTop: spacing.md,
    backgroundColor: t.bg.subtle,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: t.border.default,
  },
  noteText: { fontSize: fs(12), color: t.text.tertiary, lineHeight: fs(18) },
  shareToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: t.border.default,
    backgroundColor: t.bg.surface,
  },
  shareToggleActive: { borderColor: t.accent.primary, backgroundColor: t.accent.soft },
  actionRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  price: { fontSize: fs(26), fontWeight: '700', color: t.text.primary },
  priceSub: { fontSize: fs(13), fontWeight: '400', color: t.text.tertiary },
  feature: { fontSize: fs(13), color: t.text.primary, lineHeight: fs(20) },
  quotaTitle: { fontSize: fs(16), fontWeight: '700', color: t.text.primary, marginBottom: 4 },
  sessionList: { marginTop: spacing.md, gap: spacing.sm },
  syncBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: t.border.default,
    backgroundColor: t.bg.subtle,
  },
  syncBoxError: { borderColor: t.status.dangerSoft, backgroundColor: t.status.dangerSoft },
  syncTitle: { fontSize: fs(12), fontWeight: '700', color: t.text.primary, marginBottom: 2 },
  syncErrorText: { color: t.status.danger },
  syncButton: {
    borderWidth: 1,
    borderColor: t.accent.primary,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: t.bg.surface,
  },
  syncButtonText: { fontSize: fs(12), color: t.accent.primary, fontWeight: '700' },
  sessionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: t.border.default,
    backgroundColor: t.bg.surface,
  },
  modalRoot: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  modalBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: t.overlay.backdrop },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '78%',
    backgroundColor: t.bg.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  modalHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  modalTitle: { fontSize: fs(16), fontWeight: '700', color: t.text.primary, flex: 1 },
  modalClose: { paddingHorizontal: 6 },
  modalCloseText: { fontSize: fs(22), color: t.text.tertiary, lineHeight: fs(24) },
  modalScroll: { maxHeight: 260 },
  sourceLocator: { fontSize: fs(12), color: t.accent.primary, fontWeight: '700' },
  quoteBox: { backgroundColor: t.accent.soft, borderRadius: radius.md, padding: spacing.md, gap: 4 },
  quoteLabel: { fontSize: fs(11), fontWeight: '700', color: t.text.tertiary },
  quoteText: { fontSize: fs(13), color: t.text.primary, lineHeight: fs(20) },
  chunkText: { fontSize: fs(13), color: t.text.primary, lineHeight: fs(21) },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  previewRoot: { flex: 1, justifyContent: 'flex-end' },
  previewCard: {
    backgroundColor: t.bg.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: spacing.lg,
    paddingBottom: 28,
    maxHeight: '86%',
    gap: spacing.sm,
  },
  previewScroll: { maxHeight: 360, backgroundColor: t.bg.subtle, borderRadius: radius.md, padding: spacing.md },
  exportError: { fontSize: fs(12), color: t.status.danger },
  });
}
