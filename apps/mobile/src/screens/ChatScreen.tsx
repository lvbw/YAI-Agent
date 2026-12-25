import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { getAgent, getBuiltinModel, type AgentId } from '@yai/shared';
import type { AppController } from '../hooks/useAppController';
import { formatBytes } from '../core/format';
import { dataDestinationText, resolveModel } from '../core/models';
import { quotaPercent } from '../core/quota';
import { getCurrentSession } from '../core/state';
import { colors, radius, spacing } from '../theme';
import { MessageItem } from '../components/MessageItem';
import { Screen } from '../components/ui';

const PROMPTS: Record<AgentId, string[]> = {
  general: [
    '把这周的会议纪要整理成 3 条行动项',
    '帮我把这段话改得更简洁',
    '给我一个周末两天的杭州行程',
  ],
  research: [
    '调研 2026 年 AI 智能体 App 的竞争格局',
    '对比 Kimi、豆包、Manus 的 Agent 能力',
    '整理一份「移动端 AI 工作台」的机会简报',
  ],
  document: ['总结 3 个核心结论', '文档里有哪些关键数据？', '资料里有没有营收数据？'],
};

const PLACEHOLDERS: Record<AgentId, string> = {
  general: '问点什么，或交给它一个任务…',
  research: '输入一个研究主题…',
  document: '基于文件提问，例如「总结 3 个核心结论」…',
};

function welcomeText(agentId: AgentId, readyDocs: number): string {
  if (agentId === 'research') {
    return '给我一个主题，我会先列计划，再检索来源，最后交付一份可核对的研究简报。';
  }
  if (agentId === 'document') {
    return readyDocs > 0
      ? `已加载 ${readyDocs} 个文件。可以直接问结论、数据或细节，我会标注真实页码或段落。`
      : '先添加 PDF / Word / TXT 文件（单文件 ≤20MB），我会基于文件内容回答并标注真实页码或段落；资料无依据时会明确拒答。';
  }
  return '我可以帮你查资料、读文件、写东西。先选一个开始，或者直接输入。';
}

export function ChatScreen({ controller }: { controller: AppController }) {
  const { state, streaming, uploading } = controller;
  const [input, setInput] = useState('');
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const agentId = state.currentAgent;
  const agent = getAgent(agentId);
  const session = getCurrentSession(state);
  const resolved = resolveModel(state, state.currentModel);
  const readyDocs = session.documents.filter((doc) => doc.status === 'ready');
  const destination = dataDestinationText(state, state.currentModel);
  const percent = quotaPercent(state.quota);
  const lastMessage = session.messages[session.messages.length - 1];
  const scrollKey = `${session.id}:${session.messages.length}:${lastMessage?.text.length ?? 0}:${lastMessage?.status ?? ''}`;
  const serverSessionId = session.serverSessionId;
  const canLoadOlder = Boolean(serverSessionId && controller.historyCursors[serverSessionId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 60);
    return () => clearTimeout(timer);
  }, [scrollKey]);

  function handleSend() {
    if (streaming) return;
    const text = input.trim();
    if (!text) return;
    setInput('');
    controller.send(text);
  }

  const showFiles = agentId !== 'research';
  const canPrompt = agentId !== 'document' || readyDocs.length > 0;
  const webSearchOn = agentId === 'research' ? true : state.webSearch.general;
  const builtinEstimate = resolved.builtinId ? getBuiltinModel(resolved.builtinId).estimate : null;

  return (
    <Screen scroll={false} contentStyle={styles.screenContent}>
      <View style={styles.header}>
        <Pressable style={styles.headerPill} onPress={() => controller.openSheet({ type: 'agent' })}>
          <Text style={styles.headerPillLabel}>智能体</Text>
          <Text style={styles.headerPillValue} numberOfLines={1}>
            {agent.name} ⌄
          </Text>
        </Pressable>
        <Pressable style={styles.headerPill} onPress={() => controller.openSheet({ type: 'model', returnTo: 'chat' })}>
          <Text style={styles.headerPillLabel}>模型</Text>
          <Text style={styles.headerPillValue} numberOfLines={1}>
            {resolved.name} ⌄
          </Text>
        </Pressable>
        <Pressable style={styles.headerIconButton} onPress={() => controller.openSheet({ type: 'sessions' })}>
          <Text style={styles.headerIconText}>会话</Text>
        </Pressable>
      </View>

      <View style={styles.contextBar}>
        <Text style={styles.contextText} numberOfLines={2}>
          {destination}
          {resolved.source === 'builtin' && builtinEstimate
            ? ` · 约 ${builtinEstimate.min}–${builtinEstimate.max} 点/次${
                controller.auth
                  ? ` · 剩余 ${percent}%`
                  : controller.guestSession && controller.guestSession.remainingChats <= 0
                    ? ' · 游客体验已用完（登录继续）'
                    : ' · 游客可体验 1 次通用对话'
              }`
            : ' · 仅文本对话'}
        </Text>
        {(agentId === 'research' || agentId === 'document') && resolved.source !== 'builtin' ? (
          <Text style={styles.contextWarn}>
            {agentId === 'research' ? '研究' : '文档'}任务由内置模型执行：发送前会确认切换到内置模型，不会自动回退或扣费。
          </Text>
        ) : null}
      </View>

      <View style={styles.sessionLine}>
        <Text style={styles.sessionTitle} numberOfLines={1}>
          会话：{session.title}
        </Text>
        <Text style={styles.sessionMeta}>
          {agent.name} · 独立上下文{session.serverSessionId ? ' · 已同步' : ''}
        </Text>
      </View>

      {showFiles ? (
        <View style={styles.docsBar}>
          {session.documents.length === 0 ? (
            agentId === 'document' ? (
              <View style={styles.guideBox}>
                <Text style={styles.guideText}>
                  还没有可用文件。请先添加 PDF / Word / TXT（单文件 ≤20MB）；支持页码 / 段落引用，无依据会明确拒答。
                </Text>
                <Pressable style={styles.guideButton} onPress={controller.pickAndUploadDocument} disabled={uploading}>
                  <Text style={styles.guideButtonText}>{uploading ? '上传中…' : '＋ 添加文件'}</Text>
                </Pressable>
              </View>
            ) : null
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.docsRow}>
              {session.documents.map((doc) => (
                <View key={doc.id} style={styles.docChip}>
                  <View style={styles.flex}>
                    <Text style={styles.docName} numberOfLines={1}>
                      {doc.name}
                    </Text>
                    <Text style={styles.docMeta}>
                      {formatBytes(doc.sizeBytes)} ·{' '}
                      {doc.status === 'ready'
                        ? `可用${doc.pageCount ? ` · ${doc.pageCount} 页` : ''}${doc.chunkCount ? ` · ${doc.chunkCount} 块` : ''}`
                        : doc.status === 'indexing'
                          ? '索引中'
                          : '失败'}
                    </Text>
                    {doc.status === 'failed' && doc.error ? (
                      <Text style={styles.docError} numberOfLines={2}>
                        {doc.error}
                      </Text>
                    ) : null}
                  </View>
                  {doc.status === 'failed' ? (
                    <Pressable onPress={() => controller.retryDocument(doc)} disabled={uploading}>
                      <Text style={styles.docAction}>重试</Text>
                    </Pressable>
                  ) : null}
                  <Pressable onPress={() => controller.removeSessionDocument(doc.id)}>
                    <Text style={styles.docRemove}>×</Text>
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      ) : null}

      <ScrollView
        ref={scrollRef}
        style={styles.flex}
        contentContainerStyle={styles.messages}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {canLoadOlder || controller.olderMessagesLoading || controller.olderMessagesError ? (
          <View style={styles.olderBox}>
            {controller.olderMessagesError ? (
              <Text style={styles.olderError}>{controller.olderMessagesError}</Text>
            ) : null}
            <Pressable
              style={styles.olderButton}
              onPress={controller.loadOlderMessages}
              disabled={controller.olderMessagesLoading}
              accessibilityLabel="加载更早的云端消息"
            >
              {controller.olderMessagesLoading ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : null}
              <Text style={styles.olderButtonText}>
                {controller.olderMessagesLoading
                  ? '正在加载更早消息…'
                  : controller.olderMessagesError
                    ? '重试加载更早消息'
                    : '加载更早的云端消息'}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {session.messages.length === 0 ? (
          <View style={styles.welcome}>
            <Text style={styles.welcomeEyebrow}>{agent.name.toUpperCase()}</Text>
            <Text style={styles.welcomeTitle}>{agent.name}</Text>
            <Text style={styles.welcomeText}>{welcomeText(agentId, readyDocs.length)}</Text>
            {agentId === 'research' ? (
              <Text style={styles.welcomeNote}>默认开启联网检索 · 至少 5 个来源 · 正文带引用 · 可导出 MD / PDF</Text>
            ) : null}
            {agentId === 'document' && readyDocs.length === 0 ? (
              <Pressable style={styles.guideButton} onPress={controller.pickAndUploadDocument} disabled={uploading}>
                <Text style={styles.guideButtonText}>{uploading ? '上传中…' : '＋ 添加文件（PDF / Word / TXT）'}</Text>
              </Pressable>
            ) : null}
            {canPrompt ? (
              <View style={styles.prompts}>
                {PROMPTS[agentId].map((prompt) => (
                  <Pressable
                    key={prompt}
                    style={styles.promptChip}
                    onPress={() => {
                      if (streaming) return;
                      controller.send(prompt);
                    }}
                  >
                    <Text style={styles.promptText}>{prompt}</Text>
                    <Text style={styles.promptArrow}>›</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
        ) : (
          session.messages.map((message) => (
            <MessageItem
              key={message.id}
              message={message}
              agentId={agentId}
              onCopy={controller.copyMessage}
              onExport={(text) => void controller.exportMessage(text)}
              onRegenerate={controller.regenerate}
              onShareMessage={controller.shareMessage}
              onErrorAction={controller.handleErrorAction}
              onOpenSource={controller.openSourceDetail}
              onOpenArtifact={controller.openArtifactPreview}
              onExportArtifact={(artifact, format) => {
                void controller
                  .exportArtifactFile(artifact, format)
                  .then((result) =>
                    controller.showToast(
                      result.mode === 'shared' ? `已导出 ${result.fileName}` : `已保存到缓存：${result.fileName}`,
                    ),
                  )
                  .catch((error: unknown) =>
                    controller.showToast(error instanceof Error ? error.message : '导出失败，请重试', 'warn'),
                  );
              }}
            />
          ))
        )}
      </ScrollView>

      <View style={styles.composer}>
        <View style={styles.composerBox}>
          <TextInput
            style={styles.input}
            value={input}
            onChangeText={setInput}
            placeholder={PLACEHOLDERS[agentId]}
            placeholderTextColor="#9a9a94"
            multiline
            maxLength={8000}
            editable={!streaming}
          />
          <View style={styles.composerRow}>
            <View style={styles.composerLeft}>
              {showFiles ? (
                <Pressable
                  style={styles.toolButton}
                  onPress={controller.pickAndUploadDocument}
                  disabled={uploading}
                  accessibilityLabel="添加文件"
                >
                  {uploading ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Text style={styles.toolButtonText}>＋ 文件</Text>
                  )}
                </Pressable>
              ) : null}
              {agentId !== 'document' ? (
                <Pressable
                  style={[styles.toolButton, webSearchOn && styles.toolButtonActive]}
                  onPress={controller.toggleWebSearch}
                >
                  <Text style={[styles.toolButtonText, webSearchOn && styles.toolButtonTextActive]}>
                    {agentId === 'research' ? '联网（默认开）' : webSearchOn ? '联网 · 开' : '联网 · 关'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
            <Pressable
              style={styles.composerModel}
              onPress={() => controller.openSheet({ type: 'model', returnTo: 'chat' })}
            >
              <Text style={styles.composerModelText} numberOfLines={1}>
                {resolved.name}
              </Text>
            </Pressable>
            {streaming ? (
              <Pressable style={[styles.sendButton, styles.stopButton]} onPress={controller.stop}>
                <Text style={styles.sendButtonText}>停止</Text>
              </Pressable>
            ) : (
              <Pressable
                style={[styles.sendButton, !input.trim() && styles.sendButtonDisabled]}
                onPress={handleSend}
                disabled={!input.trim()}
              >
                <Text style={styles.sendButtonText}>发送</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screenContent: { paddingBottom: 0, paddingHorizontal: 0 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: 4,
  },
  headerPill: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  headerPillLabel: { fontSize: 10, color: colors.muted },
  headerPillValue: { fontSize: 13, fontWeight: '700', color: colors.ink },
  headerIconButton: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  headerIconText: { fontSize: 12, fontWeight: '700', color: colors.primary },
  contextBar: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 3,
  },
  contextText: { fontSize: 11, color: colors.primaryDark, lineHeight: 16 },
  contextWarn: { fontSize: 11, color: colors.amber, lineHeight: 16 },
  sessionLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: 6,
    gap: 8,
  },
  sessionTitle: { fontSize: 11, color: colors.muted, flex: 1 },
  sessionMeta: { fontSize: 10, color: colors.muted },
  docsBar: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  docsRow: { gap: spacing.sm, paddingRight: spacing.lg },
  docChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 7,
    maxWidth: 260,
  },
  docName: { fontSize: 12, fontWeight: '600', color: colors.ink },
  docMeta: { fontSize: 10, color: colors.muted, marginTop: 1 },
  docError: { fontSize: 10, color: colors.danger, marginTop: 1 },
  docAction: { fontSize: 11, color: colors.primary, fontWeight: '700' },
  docRemove: { fontSize: 18, color: colors.muted, paddingHorizontal: 2 },
  guideBox: {
    backgroundColor: colors.amberSoft,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: '#f2dfbf',
  },
  guideText: { fontSize: 12, color: '#6b4d1d', lineHeight: 18 },
  guideButton: {
    alignSelf: 'flex-start',
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  guideButtonText: { fontSize: 12, color: colors.white, fontWeight: '600' },
  messages: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  olderBox: { alignItems: 'center', gap: 4, marginBottom: spacing.sm },
  olderButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  olderButtonText: { fontSize: 11, color: colors.primary, fontWeight: '600' },
  olderError: { fontSize: 11, color: colors.danger },
  welcome: { gap: spacing.sm, paddingTop: spacing.lg },
  welcomeEyebrow: { fontSize: 11, letterSpacing: 1.2, color: colors.primary, fontWeight: '700' },
  welcomeTitle: { fontSize: 22, fontWeight: '700', color: colors.ink },
  welcomeText: { fontSize: 14, color: colors.muted, lineHeight: 21 },
  welcomeNote: { fontSize: 12, color: colors.primary, lineHeight: 18 },
  prompts: { gap: spacing.sm, marginTop: spacing.sm },
  promptChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
  },
  promptText: { fontSize: 13, color: colors.ink, flex: 1, lineHeight: 19 },
  promptArrow: { fontSize: 16, color: colors.primary },
  composer: {
    borderTopWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
  },
  composerBox: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
    gap: 8,
  },
  input: {
    minHeight: 40,
    maxHeight: 110,
    fontSize: 14,
    color: colors.ink,
    lineHeight: 20,
    paddingHorizontal: 2,
    paddingTop: 2,
  },
  composerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  composerLeft: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 },
  toolButton: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 5,
    backgroundColor: colors.surfaceMuted,
  },
  toolButtonActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  toolButtonText: { fontSize: 11, color: colors.muted, fontWeight: '600' },
  toolButtonTextActive: { color: colors.primary },
  composerModel: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 9,
    paddingVertical: 5,
    maxWidth: 104,
  },
  composerModelText: { fontSize: 11, color: colors.ink, fontWeight: '600' },
  sendButton: {
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minWidth: 54,
    alignItems: 'center',
  },
  sendButtonDisabled: { opacity: 0.4 },
  stopButton: { backgroundColor: colors.danger },
  sendButtonText: { color: colors.white, fontSize: 12, fontWeight: '700' },
});
