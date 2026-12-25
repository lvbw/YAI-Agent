import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { AgentId, Artifact, ErrorAction, Source } from '@yai/shared';
import { radius, spacing, useTheme, useThemedStyles, type ThemeTokens } from '../theme';
import type { ChatMessageItem } from '../core/types';
import { MarkdownText } from './MarkdownText';

const ACTION_LABELS: Record<ErrorAction, string> = {
  retry: '重试',
  edit_config: '编辑配置',
  switch_builtin: '切换内置模型',
  use_own_model: '使用自有模型',
  upgrade_pro: '升级 Pro',
  confirm_estimate: '确认预估',
  add_files: '添加文件',
};

export interface MessageItemProps {
  message: ChatMessageItem;
  agentId: AgentId;
  onCopy: (text: string) => void;
  onExport: (text: string) => void;
  onRegenerate: (messageId: string) => void;
  onShareMessage?: (messageId: string) => void;
  onErrorAction: (action: ErrorAction, message: ChatMessageItem) => void;
  onOpenSource: (source: Source) => void;
  onOpenArtifact: (artifact: Artifact) => void;
  onExportArtifact: (artifact: Artifact, format: 'md' | 'pdf') => void;
}

function StepIcon({ status }: { status: 'running' | 'done' | 'failed' }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  if (status === 'running') return <ActivityIndicator size="small" color={tokens.accent.primary} />;
  return (
    <View style={[styles.stepDot, status === 'failed' && styles.stepDotFailed]}>
      <Text style={styles.stepDotText}>{status === 'done' ? '✓' : '!'}</Text>
    </View>
  );
}

export function MessageItem({
  message,
  agentId,
  onCopy,
  onExport,
  onRegenerate,
  onShareMessage,
  onErrorAction,
  onOpenSource,
  onOpenArtifact,
  onExportArtifact,
}: MessageItemProps) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  if (message.role === 'system') {
    return (
      <View style={styles.systemRow}>
        <Text style={styles.systemText}>{message.text}</Text>
      </View>
    );
  }

  if (message.role === 'user') {
    return (
      <View style={styles.userRow}>
        <View style={styles.userColumn}>
          <View style={styles.userBubble}>
            <Text selectable style={styles.userText}>
              {message.text}
            </Text>
            {message.attachmentIds && message.attachmentIds.length > 0 ? (
              <Text style={styles.userAttachment}>附带 {message.attachmentIds.length} 个文件</Text>
            ) : null}
          </View>
          {onShareMessage && message.text.trim() ? (
            <Pressable style={styles.actionButton} onPress={() => onShareMessage(message.id)}>
              <Text style={styles.actionText}>分享此消息</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  }

  const streaming = message.status === 'streaming';
  const thinking = streaming && !message.text && (!message.steps || message.steps.length === 0);
  const isDocCitation = agentId === 'document' || message.sources?.some((source) => source.page || source.paragraph || source.quote);
  const errorActions: ErrorAction[] =
    message.error?.actions && message.error.actions.length > 0
      ? message.error.actions
      : message.error?.retryable
        ? ['retry']
        : [];

  return (
    <View style={styles.assistantRow}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>Y</Text>
      </View>
      <View style={styles.assistantBody}>
        <View style={styles.assistantBubble}>
          {thinking ? (
            <View style={styles.thinkingRow}>
              <ActivityIndicator size="small" color={tokens.accent.primary} />
              <Text style={styles.thinkingText}>正在思考…</Text>
            </View>
          ) : null}

          {message.steps && message.steps.length > 0 ? (
            <View style={styles.taskCard}>
              <View style={styles.taskHeader}>
                <Text style={styles.taskTitle}>执行过程</Text>
                <Text style={styles.taskCount}>{message.steps.length} 步</Text>
              </View>
              {message.steps.map((step) => (
                <View key={step.id} style={styles.taskStep}>
                  <StepIcon status={step.status} />
                  <View style={styles.flex}>
                    <Text style={styles.taskStepTitle}>{step.title}</Text>
                    {step.detail ? <Text style={styles.taskStepDetail}>{step.detail}</Text> : null}
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          {message.text ? <MarkdownText text={message.text} /> : null}
          {streaming && message.text ? <Text style={styles.cursor}>▍</Text> : null}
          {!thinking && !message.text && message.status !== 'error' ? (
            <Text style={styles.emptyAssistant}>{streaming ? '' : '（无内容）'}</Text>
          ) : null}

          {message.sources && message.sources.length > 0 ? (
            <View style={styles.sources}>
              <Text style={styles.sourcesTitle}>
                {isDocCitation ? '引用来源' : '参考来源'} · {message.sources.length}
              </Text>
              {message.sources.map((source) => {
                const locator = source.page
                  ? `第 ${source.page} 页`
                  : source.paragraph
                    ? `段落 ${source.paragraph}`
                    : '';
                const canOpenDetail = Boolean(source.page || source.paragraph || source.quote || source.attachmentId);
                const content = (
                  <>
                    <View style={styles.sourceHead}>
                      <Text style={styles.sourceTitle}>{source.title}</Text>
                      {locator ? <Text style={styles.sourceLocator}>{locator}</Text> : null}
                    </View>
                    {source.domain || source.note ? (
                      <Text style={styles.sourceMeta}>
                        {[source.domain, source.note].filter(Boolean).join(' · ')}
                      </Text>
                    ) : null}
                    {source.quote ? <Text style={styles.sourceQuote}>“{source.quote}”</Text> : null}
                  </>
                );
                return (
                  <Pressable
                    key={source.id}
                    style={styles.sourceItem}
                    onPress={() => {
                      if (canOpenDetail) onOpenSource(source);
                      else if (source.url) void Linking.openURL(source.url).catch(() => undefined);
                    }}
                  >
                    {content}
                    {canOpenDetail ? <Text style={styles.sourceAction}>查看原文定位 ›</Text> : null}
                    {!canOpenDetail && source.url ? <Text style={styles.sourceAction}>打开链接 ›</Text> : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {message.artifact ? (
            <View style={styles.artifactCard}>
              <View style={styles.artifactInfo}>
                <Text style={styles.artifactTitle}>{message.artifact.title}</Text>
                <Text style={styles.artifactMeta}>
                  {message.artifact.fileName}
                  {message.artifact.meta ? ` · ${message.artifact.meta}` : ''}
                </Text>
              </View>
              <View style={styles.artifactActions}>
                <Pressable style={styles.artifactButton} onPress={() => onOpenArtifact(message.artifact!)}>
                  <Text style={styles.artifactButtonText}>预览</Text>
                </Pressable>
                <Pressable style={styles.artifactButton} onPress={() => onExportArtifact(message.artifact!, 'md')}>
                  <Text style={styles.artifactButtonText}>导出 MD</Text>
                </Pressable>
                <Pressable style={styles.artifactButton} onPress={() => onExportArtifact(message.artifact!, 'pdf')}>
                  <Text style={styles.artifactButtonText}>导出 PDF</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {!message.artifact && message.artifactId ? (
            <View style={styles.artifactCard}>
              <Text style={styles.artifactMeta}>含云端产物引用（跨设备同步；可在生成设备预览或导出）</Text>
            </View>
          ) : null}

          {message.error ? (
            <View style={styles.errorCard}>
              <Text style={styles.errorTitle}>生成失败（未扣费）</Text>
              <Text style={styles.errorMessage}>{message.error.message}</Text>
              {errorActions.length > 0 ? (
                <View style={styles.errorActions}>
                  {errorActions.map((action) => (
                    <Pressable
                      key={action}
                      style={styles.errorAction}
                      onPress={() => onErrorAction(action, message)}
                    >
                      <Text style={styles.errorActionText}>{ACTION_LABELS[action]}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}

          <View style={styles.metaRow}>
            {message.finishReason === 'stopped' || message.status === 'stopped' ? (
              <Text style={styles.metaWarn}>已停止生成</Text>
            ) : null}
            {message.finishReason === 'refused' || message.status === 'refused' ? (
              <Text style={styles.metaWarn}>未找到依据，已拒答</Text>
            ) : null}
            {message.modelSource === 'builtin' ? (
              <Text style={styles.metaText}>
                由 {message.usage?.modelName ?? message.modelName ?? 'YAI 模型'} 生成
                {message.usage ? ` · 消耗 ${message.usage.quotaCharged} 额度` : message.error ? ' · 未产生消耗' : ''}
              </Text>
            ) : message.modelSource === 'custom' || message.modelSource === 'local' ? (
              <Text style={styles.metaText}>
                由 {message.modelName ?? (message.modelSource === 'local' ? '本地模型' : '自有模型')} 生成 ·{' '}
                {message.modelSource === 'local' ? '本地模型' : '自有模型'}，不扣平台额度
              </Text>
            ) : null}
            {message.meta?.personaLabel ? (
              <Text style={styles.metaText}>人设：{message.meta.personaLabel}</Text>
            ) : null}
            {message.meta?.memoryCount && message.meta.memoryCount > 0 ? (
              <Text style={styles.metaText}>参考 {message.meta.memoryCount} 条记忆</Text>
            ) : null}
          </View>
        </View>

        {!streaming && (message.text || message.status === 'stopped' || message.status === 'error') ? (
          <View style={styles.actionsRow}>
            {message.text ? (
              <>
                <Pressable style={styles.actionButton} onPress={() => onCopy(message.text)}>
                  <Text style={styles.actionText}>复制</Text>
                </Pressable>
                <Pressable style={styles.actionButton} onPress={() => onExport(message.text)}>
                  <Text style={styles.actionText}>导出</Text>
                </Pressable>
                {onShareMessage ? (
                  <Pressable style={styles.actionButton} onPress={() => onShareMessage(message.id)}>
                    <Text style={styles.actionText}>分享此消息</Text>
                  </Pressable>
                ) : null}
              </>
            ) : null}
            <Pressable style={styles.actionButton} onPress={() => onRegenerate(message.id)}>
              <Text style={styles.actionText}>{message.status === 'error' ? '重试 / 重新生成' : '重新生成'}</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function createStyles(t: ThemeTokens, fs: (n: number) => number) {
  return StyleSheet.create({
  flex: { flex: 1 },
  systemRow: { alignItems: 'center', marginVertical: spacing.xs },
  systemText: {
    fontSize: fs(11),
    color: t.text.tertiary,
    backgroundColor: t.bg.subtle,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: t.border.default,
  },
  userRow: { flexDirection: 'row', justifyContent: 'flex-end', marginBottom: spacing.md },
  userColumn: { alignItems: 'flex-end', gap: 4, maxWidth: '86%' },
  userBubble: {
    maxWidth: '100%',
    backgroundColor: t.accent.primary,
    borderRadius: radius.lg,
    borderBottomRightRadius: 4,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 4,
  },
  userText: { color: t.accent.onAccent, fontSize: fs(14), lineHeight: fs(21) },
  userAttachment: { color: t.accent.onAccent, fontSize: fs(11) },
  assistantRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: 10,
    backgroundColor: t.accent.soft,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  avatarText: { color: t.accent.primary, fontWeight: '700', fontSize: fs(13) },
  assistantBody: { flex: 1, gap: 6 },
  assistantBubble: {
    backgroundColor: t.bg.surface,
    borderRadius: radius.lg,
    borderTopLeftRadius: 4,
    borderWidth: 1,
    borderColor: t.border.default,
    padding: 12,
    gap: 10,
  },
  thinkingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  thinkingText: { fontSize: fs(13), color: t.text.tertiary },
  cursor: { fontSize: fs(14), color: t.accent.primary, marginTop: -6 },
  emptyAssistant: { fontSize: fs(12), color: t.text.tertiary },
  taskCard: {
    backgroundColor: t.bg.subtle,
    borderRadius: radius.md,
    padding: 10,
    gap: 8,
    borderWidth: 1,
    borderColor: t.border.default,
  },
  taskHeader: { flexDirection: 'row', justifyContent: 'space-between' },
  taskTitle: { fontSize: fs(12), fontWeight: '700', color: t.text.primary },
  taskCount: { fontSize: fs(11), color: t.text.tertiary },
  taskStep: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  stepDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: t.accent.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepDotFailed: { backgroundColor: t.status.danger },
  stepDotText: { color: t.accent.onAccent, fontSize: fs(10), fontWeight: '700' },
  taskStepTitle: { fontSize: fs(12), color: t.text.primary, lineHeight: fs(17) },
  taskStepDetail: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(16) },
  sources: { gap: 6 },
  sourcesTitle: { fontSize: fs(12), fontWeight: '700', color: t.text.tertiary },
  sourceItem: {
    backgroundColor: t.bg.subtle,
    borderRadius: radius.sm,
    padding: 9,
    borderWidth: 1,
    borderColor: t.border.default,
    gap: 3,
  },
  sourceHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  sourceTitle: { fontSize: fs(12), fontWeight: '600', color: t.text.primary, flex: 1 },
  sourceLocator: { fontSize: fs(11), color: t.accent.primary, fontWeight: '700' },
  sourceMeta: { fontSize: fs(11), color: t.text.tertiary },
  sourceQuote: { fontSize: fs(11), color: t.text.primary, lineHeight: fs(16), fontStyle: 'italic' },
  sourceAction: { fontSize: fs(11), color: t.accent.primary, fontWeight: '600' },
  artifactCard: {
    backgroundColor: t.accent.soft,
    borderRadius: radius.md,
    padding: 10,
    gap: 8,
  },
  artifactInfo: { gap: 2 },
  artifactTitle: { fontSize: fs(13), fontWeight: '700', color: t.accent.strong },
  artifactMeta: { fontSize: fs(11), color: t.text.tertiary },
  artifactActions: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  artifactButton: {
    backgroundColor: t.bg.surface,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: t.accent.primary,
  },
  artifactButtonText: { fontSize: fs(11), color: t.accent.primary, fontWeight: '600' },
  errorCard: {
    backgroundColor: t.status.dangerSoft,
    borderRadius: radius.md,
    padding: 10,
    gap: 6,
  },
  errorTitle: { fontSize: fs(12), fontWeight: '700', color: t.status.danger },
  errorMessage: { fontSize: fs(12), color: t.text.primary, lineHeight: fs(18) },
  errorActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  errorAction: {
    backgroundColor: t.bg.surface,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: t.status.danger,
  },
  errorActionText: { fontSize: fs(11), color: t.status.danger, fontWeight: '600' },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metaText: { fontSize: fs(11), color: t.text.tertiary },
  metaWarn: { fontSize: fs(11), color: t.status.warning, fontWeight: '600' },
  actionsRow: { flexDirection: 'row', gap: 6, marginTop: 2 },
  actionButton: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: t.bg.surface,
    borderWidth: 1,
    borderColor: t.border.default,
  },
  actionText: { fontSize: fs(11), color: t.text.tertiary },
  });
}
