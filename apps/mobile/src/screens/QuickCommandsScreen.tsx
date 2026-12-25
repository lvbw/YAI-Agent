import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  QUICK_COMMAND_CONTENT_MAX,
  QUICK_COMMAND_TITLE_MAX,
  type QuickCommand,
  type QuickCommandScope,
} from '@yai/shared';
import type { AppController } from '../hooks/useAppController';
import {
  QUICK_COMMAND_INSERT_NOTE,
  QUICK_COMMAND_SCOPE_LABELS,
  QUICK_COMMAND_SCOPE_OPTIONS,
  hasDuplicateQuickCommandTitle,
  quickCommandScopeLabel,
  sortQuickCommands,
  validateQuickCommandDraft,
  type QuickCommandDraftErrors,
} from '../core/personalization';
import { radius, spacing, useTheme, useThemedStyles, type ThemeTokens } from '../theme';
import { Badge, Button, Card, Chip, EmptyHint, Screen, Sheet } from '../components/ui';

interface EditorState {
  id?: string;
  title: string;
  content: string;
  scope: QuickCommandScope;
}

const EMPTY_EDITOR: EditorState = { title: '', content: '', scope: 'all' };

export function QuickCommandsScreen({ controller }: { controller: AppController }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { state, auth, personalizationRevision } = controller;
  const limit = controller.personalizationLimits.quickCommands;
  const items = useMemo(() => sortQuickCommands(state.quickCommands), [state.quickCommands]);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [errors, setErrors] = useState<QuickCommandDraftErrors>({});
  const [saving, setSaving] = useState(false);

  const atLimit = items.length >= limit;

  // 冲突载入云端版本 / 同步后，若正在编辑同一模板则刷新草稿
  useEffect(() => {
    if (!editor?.id) return;
    const current = state.quickCommands.find((item) => item.id === editor.id);
    if (!current) return;
    setEditor((previous) =>
      previous && previous.id === current.id
        ? { id: current.id, title: current.title, content: current.content, scope: current.scope }
        : previous,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personalizationRevision]);

  function openCreate() {
    if (atLimit) {
      controller.showToast(`快捷指令最多 ${limit} 条，请先删除不用的模板`, 'warn');
      return;
    }
    setErrors({});
    setEditor({ ...EMPTY_EDITOR });
  }

  function openEdit(item: QuickCommand) {
    setErrors({});
    setEditor({ id: item.id, title: item.title, content: item.content, scope: item.scope });
  }

  function closeEditor() {
    if (saving) return;
    setEditor(null);
    setErrors({});
  }

  function updateEditor(patch: Partial<EditorState>) {
    setEditor((current) => (current ? { ...current, ...patch } : current));
    setErrors((current) => ({
      ...current,
      ...(patch.title !== undefined ? { title: undefined } : {}),
      ...(patch.content !== undefined ? { content: undefined } : {}),
      ...(patch.scope !== undefined ? { scope: undefined } : {}),
    }));
  }

  async function handleSave() {
    if (!editor || saving) return;
    const validation = validateQuickCommandDraft({
      title: editor.title,
      content: editor.content,
      scope: editor.scope,
    });
    if (!validation.ok) {
      setErrors(validation.errors);
      const first = validation.errors.title ?? validation.errors.content ?? validation.errors.scope;
      controller.showToast(first ?? '请检查快捷指令字段', 'warn');
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const result = editor.id
        ? await controller.updateQuickCommand(editor.id, {
            title: validation.value.title,
            content: validation.value.content,
            scope: validation.value.scope,
          })
        : await controller.createQuickCommand(validation.value);
      if (result.ok) {
        setEditor(null);
      }
      // 保存失败 / 409 冲突：保留草稿与当前编辑状态，等待用户重试或载入云端版本
    } finally {
      setSaving(false);
    }
  }

  const duplicate = editor
    ? hasDuplicateQuickCommandTitle(items, editor.title, editor.id)
    : false;

  return (
    <Screen contentStyle={styles.content}>
      <View style={styles.headRow}>
        <Pressable style={styles.backButton} onPress={controller.closePersonalizationPage} accessibilityLabel="返回">
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <View style={styles.head}>
          <Text style={styles.eyebrow}>QUICK COMMANDS</Text>
          <Text style={styles.title}>快捷指令</Text>
        </View>
        <Badge label={`${items.length} / ${limit}`} tone={atLimit ? 'amber' : 'primary'} />
      </View>

      <Text style={styles.subtitle}>
        标题 ≤{QUICK_COMMAND_TITLE_MAX} 字、内容 ≤{QUICK_COMMAND_CONTENT_MAX} 字；最多 {limit} 条；首版预置 4 条可编辑示例。
        {QUICK_COMMAND_INSERT_NOTE}
      </Text>

      <Card style={styles.syncCard}>
        <Text style={styles.syncText}>
          {auth
            ? '账号级同步：新增 / 编辑 / 删除会写入账号；编辑携带 baseVersion，其他设备已更新时返回 409 并提示，草稿不会丢失。'
            : '未登录：快捷指令仅保存在本机，登录后同步到账号（账号为空时采纳本机模板）。'}
        </Text>
      </Card>

      <Button
        title={atLimit ? `已达 ${limit} 条上限，请先删除不用的模板` : '＋ 新建快捷指令'}
        variant={atLimit ? 'secondary' : 'primary'}
        disabled={atLimit}
        onPress={openCreate}
      />

      {items.length === 0 ? (
        <Card style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>还没有快捷指令</Text>
          <EmptyHint text="新建常用提示词模板，在对话输入框左侧的「快捷指令」按钮中即可一键插入（不自动发送）。" />
          <Button title="＋ 新建快捷指令" size="sm" onPress={openCreate} />
        </Card>
      ) : (
        items.map((item) => (
          <Card key={item.id} style={styles.itemCard}>
            <View style={styles.itemHead}>
              <View style={styles.flex}>
                <View style={styles.itemTitleRow}>
                  <Text style={styles.itemTitle}>{item.title}</Text>
                  <Badge label={quickCommandScopeLabel(item.scope)} tone="blue" />
                  <Badge label={item.source === 'preset' ? '预置' : '自定义'} tone={item.source === 'preset' ? 'neutral' : 'primary'} />
                </View>
                <Text style={styles.itemContent}>{item.content}</Text>
                <Text style={styles.itemMeta}>版本 v{item.version} · 仅当前智能体可用时显示</Text>
              </View>
            </View>
            <View style={styles.itemActions}>
              <Button
                title="编辑"
                variant="secondary"
                size="sm"
                onPress={() => openEdit(item)}
                style={styles.flex}
              />
              <Button
                title="删除"
                variant="secondary"
                size="sm"
                onPress={() => controller.askDeleteQuickCommand(item.id, item.title)}
                style={styles.flex}
              />
            </View>
          </Card>
        ))
      )}

      <Card style={styles.noteCard}>
        <Text style={styles.noteText}>
          删除需要确认；删除预置模板后不会重新播种。标题可以重复但会提示，不阻止保存；空标题或空内容会定位字段且不保存。
          编辑冲突（409）时会提示云端当前版本，并可选择载入云端版本或保留草稿。
        </Text>
      </Card>

      <Sheet
        visible={Boolean(editor)}
        title={editor?.id ? '编辑快捷指令' : '新建快捷指令'}
        onClose={closeEditor}
      >
        {editor ? (
          <View style={styles.editor}>
            <View style={styles.fieldHead}>
              <Text style={styles.fieldLabel}>标题</Text>
              <Text style={styles.counter}>
                {editor.title.length} / {QUICK_COMMAND_TITLE_MAX}
              </Text>
            </View>
            <TextInput
              style={[styles.input, errors.title ? styles.inputError : null]}
              value={editor.title}
              onChangeText={(text) => updateEditor({ title: text.slice(0, QUICK_COMMAND_TITLE_MAX) })}
              placeholder="如：总结成 3 条"
              placeholderTextColor={tokens.text.disabled}
              maxLength={QUICK_COMMAND_TITLE_MAX}
              editable={!saving}
              accessibilityLabel="快捷指令标题"
            />
            {errors.title ? <Text style={styles.errorText}>{errors.title}</Text> : null}
            {duplicate ? (
              <Text style={styles.warnText}>已有同名快捷指令；标题可重复，仍可保存。</Text>
            ) : null}

            <View style={styles.fieldHead}>
              <Text style={styles.fieldLabel}>内容</Text>
              <Text style={styles.counter}>
                {editor.content.length} / {QUICK_COMMAND_CONTENT_MAX}
              </Text>
            </View>
            <TextInput
              style={[styles.input, styles.textArea, errors.content ? styles.inputError : null]}
              value={editor.content}
              onChangeText={(text) => updateEditor({ content: text.slice(0, QUICK_COMMAND_CONTENT_MAX) })}
              placeholder="输入要插入输入框的提示词内容"
              placeholderTextColor={tokens.text.disabled}
              maxLength={QUICK_COMMAND_CONTENT_MAX}
              multiline
              editable={!saving}
              accessibilityLabel="快捷指令内容"
            />
            {errors.content ? <Text style={styles.errorText}>{errors.content}</Text> : null}

            <Text style={styles.fieldLabel}>适用智能体</Text>
            <View style={styles.chipRow}>
              {QUICK_COMMAND_SCOPE_OPTIONS.map((scope) => (
                <Chip
                  key={scope}
                  label={QUICK_COMMAND_SCOPE_LABELS[scope]}
                  active={editor.scope === scope}
                  disabled={saving}
                  onPress={() => updateEditor({ scope })}
                />
              ))}
            </View>

            <View style={styles.editorActions}>
              <Button
                title={saving ? '正在保存…' : '保存'}
                loading={saving}
                disabled={saving}
                onPress={() => void handleSave()}
                style={styles.flex}
              />
              <Button
                title="取消"
                variant="secondary"
                disabled={saving}
                onPress={closeEditor}
                style={styles.flex}
              />
            </View>
          </View>
        ) : null}
      </Sheet>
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
    subtitle: { fontSize: fs(12), color: t.text.tertiary, lineHeight: fs(18) },
    syncCard: { backgroundColor: t.bg.subtle },
    syncText: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(17) },
    emptyCard: { gap: spacing.sm },
    emptyTitle: { fontSize: fs(14), fontWeight: '700', color: t.text.primary },
    itemCard: { gap: spacing.sm },
    itemHead: { flexDirection: 'row', gap: spacing.sm },
    itemTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' },
    itemTitle: { fontSize: fs(14), fontWeight: '700', color: t.text.primary },
    itemContent: { fontSize: fs(13), color: t.text.secondary, lineHeight: fs(19), marginTop: 4 },
    itemMeta: { fontSize: fs(10), color: t.text.tertiary, marginTop: 4 },
    itemActions: { flexDirection: 'row', gap: spacing.sm },
    noteCard: { backgroundColor: t.bg.subtle },
    noteText: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(17) },
    editor: { gap: spacing.sm, paddingBottom: spacing.md },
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
    textArea: { minHeight: 110, textAlignVertical: 'top' },
    inputError: { borderColor: t.status.danger },
    errorText: { fontSize: fs(12), color: t.status.danger, lineHeight: fs(17) },
    warnText: { fontSize: fs(11), color: t.status.warning, lineHeight: fs(16) },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    editorActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs, flexWrap: 'wrap' },
  });
}
