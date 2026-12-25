import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  PERSONA_INSTRUCTIONS_MAX,
  PERSONA_ROLE_MAX,
  PERSONA_STYLES,
  PERSONA_STYLE_LABELS,
  validatePersonaInput,
  type PersonaInput,
  type PersonaStyle,
} from '@yai/shared';
import type { AppController } from '../hooks/useAppController';
import {
  PERSONA_BYOK_NOTE,
  PERSONA_EXAMPLE,
  TASK_AGENT_STRUCTURE_NOTE,
  defaultPersonaDraft,
  personaInputFromPersona,
  personaSummary,
} from '../core/personalization';
import { radius, spacing, useTheme, useThemedStyles, type ThemeTokens } from '../theme';
import { Badge, Button, Card, Chip, Screen, SectionLabel } from '../components/ui';

export function PersonaScreen({ controller }: { controller: AppController }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { state, auth, personalizationRevision } = controller;
  const [draft, setDraft] = useState<PersonaInput>(() => personaInputFromPersona(state.persona));
  const [errors, setErrors] = useState<{ role?: string; instructions?: string }>({});
  const [saving, setSaving] = useState(false);

  // 云端同步 / 冲突载入 / 保存成功后用最新已生效人设重置草稿
  useEffect(() => {
    setDraft(personaInputFromPersona(state.persona));
    setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personalizationRevision]);

  function updateDraft(patch: Partial<PersonaInput>) {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors((current) => ({
      ...current,
      ...(patch.role !== undefined ? { role: undefined } : {}),
      ...(patch.instructions !== undefined ? { instructions: undefined } : {}),
    }));
  }

  async function handleSave() {
    if (saving) return;
    const validation = validatePersonaInput(draft);
    if (!validation.ok) {
      const next: { role?: string; instructions?: string } = {};
      for (const issue of validation.issues) {
        if (issue.path === 'role' && !next.role) next.role = issue.message;
        if (issue.path === 'instructions' && !next.instructions) next.instructions = issue.message;
      }
      setErrors(next);
      controller.showToast(next.role ?? next.instructions ?? '请检查人设字段', 'warn');
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      await controller.savePersona(validation.value);
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    setDraft(defaultPersonaDraft());
    setErrors({});
    controller.showToast('已清空为默认人设，点击「保存人设」后生效');
  }

  return (
    <Screen contentStyle={styles.content}>
      <View style={styles.headRow}>
        <Pressable style={styles.backButton} onPress={controller.closePersonalizationPage} accessibilityLabel="返回">
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <View style={styles.head}>
          <Text style={styles.eyebrow}>PERSONA</Text>
          <Text style={styles.title}>人设与自定义指令</Text>
        </View>
        <Badge label="P0" tone="primary" />
      </View>

      <Text style={styles.subtitle}>
        设定它是谁、怎么回答。人设会作用于所有智能体的下一轮回复；任务结构、引用与安全规则不会被覆盖。
      </Text>

      <Card style={styles.summaryCard}>
        <Text style={styles.summaryLabel}>当前已生效</Text>
        <Text style={styles.summaryValue}>{personaSummary(state.persona)}</Text>
        <Text style={styles.summaryMeta}>
          {auth
            ? `账号级同步 · 版本 v${state.persona.version} · 保存时携带 baseVersion，冲突会提示并保留草稿`
            : `本机模式 · 版本 v${state.persona.version} · 登录后同步到账号`}
        </Text>
      </Card>

      <Card style={styles.formCard}>
        <View style={styles.fieldHead}>
          <Text style={styles.fieldLabel}>角色设定</Text>
          <Text style={styles.counter}>
            {draft.role.length} / {PERSONA_ROLE_MAX}
          </Text>
        </View>
        <TextInput
          style={[styles.input, errors.role ? styles.inputError : null]}
          value={draft.role}
          onChangeText={(text) => updateDraft({ role: text.slice(0, PERSONA_ROLE_MAX) })}
          placeholder="如：严谨但直接的产品顾问"
          placeholderTextColor={tokens.text.disabled}
          maxLength={PERSONA_ROLE_MAX}
          editable={!saving}
          accessibilityLabel="角色设定"
        />
        {errors.role ? <Text style={styles.errorText}>{errors.role}</Text> : null}
        <Text style={styles.fieldHint}>可空；不自动推断，只由你填写。角色不超过 {PERSONA_ROLE_MAX} 字。</Text>

        <Text style={styles.fieldLabel}>回答风格</Text>
        <View style={styles.chipRow}>
          {PERSONA_STYLES.map((style: PersonaStyle) => (
            <Chip
              key={style}
              label={PERSONA_STYLE_LABELS[style]}
              active={draft.style === style}
              disabled={saving}
              onPress={() => updateDraft({ style })}
            />
          ))}
        </View>

        <View style={styles.fieldHead}>
          <Text style={styles.fieldLabel}>自定义指令</Text>
          <Text style={styles.counter}>
            {draft.instructions.length} / {PERSONA_INSTRUCTIONS_MAX}
          </Text>
        </View>
        <TextInput
          style={[styles.input, styles.textArea, errors.instructions ? styles.inputError : null]}
          value={draft.instructions}
          onChangeText={(text) => updateDraft({ instructions: text.slice(0, PERSONA_INSTRUCTIONS_MAX) })}
          placeholder="如：先给结论，再给 2–3 个要点；不要客套；不确定时明确说明。"
          placeholderTextColor={tokens.text.disabled}
          maxLength={PERSONA_INSTRUCTIONS_MAX}
          multiline
          editable={!saving}
          accessibilityLabel="自定义指令"
        />
        {errors.instructions ? <Text style={styles.errorText}>{errors.instructions}</Text> : null}
        <Text style={styles.fieldHint}>用于补充偏好、禁忌与格式；不超过 {PERSONA_INSTRUCTIONS_MAX} 字，可空。</Text>

        <View style={styles.actionRow}>
          <Button
            title="填入示例"
            variant="secondary"
            size="sm"
            disabled={saving}
            onPress={() => {
              setDraft({ ...PERSONA_EXAMPLE });
              setErrors({});
            }}
            style={styles.flex}
          />
          <Button
            title="恢复默认"
            variant="secondary"
            size="sm"
            disabled={saving}
            onPress={handleReset}
            style={styles.flex}
          />
        </View>
        <Button
          title={saving ? '正在保存…' : '保存人设'}
          loading={saving}
          disabled={saving}
          onPress={() => void handleSave()}
        />
        <Text style={styles.saveHint}>
          保存后下一轮生效；已有消息不会重写。清空角色 / 指令并选择「默认」即恢复默认。
        </Text>
      </Card>

      <SectionLabel title="任务型智能体保留结构" hint="不可被个性化覆盖" />
      <Card style={styles.noteCard}>
        <Text style={styles.noteText}>{TASK_AGENT_STRUCTURE_NOTE}</Text>
        <Text style={styles.noteText}>{PERSONA_BYOK_NOTE}</Text>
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
    title: { fontSize: fs(22), fontWeight: '700', color: t.text.primary },
    subtitle: { fontSize: fs(13), color: t.text.tertiary, lineHeight: fs(19) },
    summaryCard: { backgroundColor: t.bg.subtle },
    summaryLabel: { fontSize: fs(11), color: t.text.tertiary, fontWeight: '700' },
    summaryValue: { fontSize: fs(15), fontWeight: '700', color: t.text.primary },
    summaryMeta: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(16) },
    formCard: { gap: spacing.sm },
    fieldHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    fieldLabel: { fontSize: fs(13), fontWeight: '700', color: t.text.primary },
    counter: { fontSize: fs(11), color: t.text.tertiary },
    input: {
      minHeight: 44,
      borderWidth: 1,
      borderColor: t.border.default,
      borderRadius: radius.md,
      backgroundColor: t.bg.subtle,
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
      fontSize: fs(14),
      color: t.text.primary,
      lineHeight: fs(20),
    },
    textArea: { minHeight: 120, textAlignVertical: 'top' },
    inputError: { borderColor: t.status.danger },
    fieldHint: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(16) },
    errorText: { fontSize: fs(12), color: t.status.danger, lineHeight: fs(17) },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    actionRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs, flexWrap: 'wrap' },
    saveHint: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(16) },
    noteCard: { backgroundColor: t.accent.soft, borderColor: t.accent.primary },
    noteText: { fontSize: fs(12), color: t.accent.strong, lineHeight: fs(18) },
  });
}
