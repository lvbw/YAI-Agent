import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AGENTS, P1_AGENTS, getBuiltinModel } from '@yai/shared';
import type { AppController } from '../hooks/useAppController';
import { colors, radius, spacing } from '../theme';
import { Badge, Card, Screen, SectionLabel } from '../components/ui';

export function AgentsScreen({ controller }: { controller: AppController }) {
  const currentAgent = controller.state.currentAgent;
  return (
    <Screen contentStyle={styles.content}>
      <View style={styles.head}>
        <Text style={styles.eyebrow}>AGENTS / P0</Text>
        <Text style={styles.title}>智能体</Text>
        <Text style={styles.subtitle}>按任务切换，模型与各自会话独立保存，不把上一个智能体的上下文带进来。</Text>
      </View>

      <View style={styles.list}>
        {AGENTS.map((agent) => {
          const current = agent.id === currentAgent;
          const defaultModel = getBuiltinModel(agent.defaultModelId);
          const sessionCount = controller.state.sessions[agent.id].length;
          const messageCount = controller.state.sessions[agent.id].reduce((sum, session) => sum + session.messages.length, 0);
          return (
            <Pressable
              key={agent.id}
              style={[styles.agentCard, current && styles.agentCardCurrent]}
              onPress={() => controller.selectAgent(agent.id)}
            >
              <View style={styles.agentCardHead}>
                <View style={styles.agentTitleRow}>
                  <View style={[styles.agentIcon, current && styles.agentIconCurrent]}>
                    <Text style={[styles.agentIconText, current && styles.agentIconTextCurrent]}>
                      {agent.name.slice(0, 1)}
                    </Text>
                  </View>
                  <View>
                    <Text style={styles.agentName}>{agent.name}</Text>
                    <Text style={styles.agentDesc}>{agent.description}</Text>
                  </View>
                </View>
                {current ? <Badge label="当前" tone="primary" /> : <Text style={styles.useText}>使用 ›</Text>}
              </View>
              <View style={styles.tags}>
                {agent.tools.map((tool) => (
                  <View key={tool} style={styles.tag}>
                    <Text style={styles.tagText}>{tool}</Text>
                  </View>
                ))}
              </View>
              <Text style={styles.agentMeta}>
                默认内置模型：{defaultModel.name}（约 {defaultModel.estimate.min}–{defaultModel.estimate.max} 点 / 次） · 独立会话 {sessionCount} 个 · {messageCount} 条消息
              </Text>
              {agent.id === 'research' ? (
                <Text style={styles.agentHint}>默认开启联网检索；来源不足或检索失败会明确说明，不编造来源、不声称已核实。</Text>
              ) : null}
              {agent.id === 'document' ? (
                <Text style={styles.agentHint}>文件范围 = 文档助手内已加载文件 + 当前会话附件；引用真实页码 / 段落，无依据明确拒答。</Text>
              ) : null}
              {agent.id === 'general' ? (
                <Text style={styles.agentHint}>支持多轮、流式、停止、重试、重新生成；可手动开关联网；内置模型支持文件，自有模型 P0 仅文本。</Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>

      <SectionLabel title="P1 / 规划中" hint="仅展示禁用态" />
      {P1_AGENTS.map((agent) => (
        <Pressable key={agent.id} style={[styles.agentCard, styles.p1Card]} onPress={controller.askSelectP1}>
          <View style={styles.agentCardHead}>
            <View style={styles.agentTitleRow}>
              <View style={[styles.agentIcon, styles.p1Icon]}>
                <Text style={styles.agentIconText}>{agent.name.slice(0, 1)}</Text>
              </View>
              <View style={styles.flex}>
                <Text style={[styles.agentName, styles.p1Text]}>{agent.name}</Text>
                <Text style={[styles.agentDesc, styles.p1Text]}>{agent.description}</Text>
              </View>
            </View>
            <Badge label="P1 · 暂不可用" />
          </View>
          <Text style={styles.agentHint}>写作助手在 P1 规划中，点击只提示、不切换。</Text>
        </Pressable>
      ))}

      <Card style={styles.noteCard}>
        <Text style={styles.noteTitle}>切换规则</Text>
        <Text style={styles.noteText}>· 每个智能体维护独立会话，切换后各自历史不丢失。</Text>
        <Text style={styles.noteText}>· 模型是全局选择，不随智能体切换；切换模型只影响后续消息。</Text>
        <Text style={styles.noteText}>· 生成中禁止切换智能体或模型，先停止再切换。</Text>
        <Text style={styles.noteText}>· 研究 / 文档任务由内置模型执行，当前为自有 / 本地模型时发送前需显式确认切换。</Text>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: spacing.sm },
  head: { gap: 4, marginBottom: spacing.xs },
  eyebrow: { fontSize: 11, letterSpacing: 1.2, color: colors.primary, fontWeight: '700' },
  title: { fontSize: 26, fontWeight: '700', color: colors.ink },
  subtitle: { fontSize: 13, color: colors.muted, lineHeight: 19 },
  list: { gap: spacing.sm },
  agentCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: 8,
  },
  agentCardCurrent: { borderColor: colors.primary, backgroundColor: '#f7fbf9' },
  agentCardHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  agentTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  agentIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  agentIconCurrent: { backgroundColor: colors.primary, borderColor: colors.primary },
  agentIconText: { fontSize: 15, fontWeight: '700', color: colors.ink },
  agentIconTextCurrent: { color: colors.white },
  agentName: { fontSize: 15, fontWeight: '700', color: colors.ink },
  agentDesc: { fontSize: 12, color: colors.muted, marginTop: 2 },
  useText: { fontSize: 12, color: colors.primary, fontWeight: '600' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: { backgroundColor: colors.primarySoft, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 3 },
  tagText: { fontSize: 11, color: colors.primary, fontWeight: '600' },
  agentMeta: { fontSize: 11, color: colors.muted, lineHeight: 16 },
  agentHint: { fontSize: 11, color: colors.muted, lineHeight: 17 },
  p1Card: { opacity: 0.7, marginTop: spacing.xs },
  p1Icon: { backgroundColor: colors.surfaceMuted },
  p1Text: { color: colors.muted },
  noteCard: { marginTop: spacing.sm },
  noteTitle: { fontSize: 13, fontWeight: '700', color: colors.ink },
  noteText: { fontSize: 12, color: colors.muted, lineHeight: 18 },
});
