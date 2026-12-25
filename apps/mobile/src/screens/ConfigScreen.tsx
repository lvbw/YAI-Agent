import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  PROVIDER_PRESETS,
  getProviderPreset,
  validateModelConfig,
  type ByokFieldError,
  type ByokTestResult,
  type ProviderId,
} from '@yai/shared';
import type { AppController } from '../hooks/useAppController';
import { loadModelKey } from '../security/keyStore';
import { testConnectionOnDevice } from '../providers/directClient';
import { radius, spacing, useTheme, useThemedStyles, type ThemeTokens } from '../theme';
import { Button, Chip, Screen } from '../components/ui';

export function ConfigScreen({ controller }: { controller: AppController }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const existing = controller.configTarget?.modelId
    ? controller.state.customModels.find((model) => model.id === controller.configTarget?.modelId)
    : undefined;
  const initialPreset = getProviderPreset(existing?.providerId ?? 'deepseek');

  const [providerId, setProviderId] = useState<ProviderId>(existing?.providerId ?? 'deepseek');
  const [name, setName] = useState(existing?.name ?? initialPreset.defaultName);
  const [baseUrl, setBaseUrl] = useState(existing?.baseUrl ?? initialPreset.defaultBaseUrl);
  const [model, setModel] = useState(existing?.model ?? initialPreset.defaultModel);
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<ByokTestResult | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const preset = getProviderPreset(providerId);
  const keyRequired = preset.keyRequired;

  function clearResult() {
    setResult(null);
    setSaveError(null);
  }

  function editField(setter: (value: string) => void, value: string) {
    setter(value);
    // 编辑任一字段都会清除上一次测试结果（AC-B02 / B03）
    clearResult();
  }

  function selectProvider(next: ProviderId) {
    const nextPreset = getProviderPreset(next);
    setProviderId(next);
    setName(nextPreset.defaultName);
    setBaseUrl(nextPreset.defaultBaseUrl);
    setModel(nextPreset.defaultModel);
    setApiKey('');
    setShowKey(false);
    clearResult();
  }

  function fieldError(field: ByokFieldError['field']): string | undefined {
    return result?.fieldErrors?.find((item) => item.field === field)?.message;
  }

  async function handleTest() {
    if (testing) return;
    setResult(null);
    setSaveError(null);
    let effectiveKey = apiKey.trim();
    if (!effectiveKey && existing) {
      // 编辑已保存模型时，仅在内存中读取原 Key 用于校验 / 测试；绝不在界面回显
      effectiveKey = (await loadModelKey(existing.id).catch(() => null)) ?? '';
    }
    const fieldErrors = validateModelConfig({
      providerId,
      name,
      baseUrl,
      model,
      apiKey: effectiveKey,
    });
    if (fieldErrors.length > 0) {
      setResult({ ok: false, code: 'VALIDATION', message: '请先修正表单中的错误', fieldErrors });
      return;
    }
    setTesting(true);
    try {
      const next = await testConnectionOnDevice({ providerId, name, baseUrl, model, apiKey: effectiveKey });
      setResult(next);
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : '测试失败，请重试' });
    } finally {
      setTesting(false);
    }
  }

  async function handleSave() {
    if (saving || !result?.ok) return;
    setSaving(true);
    setSaveError(null);
    try {
      await controller.saveCustomModel({
        ...(existing ? { id: existing.id } : {}),
        providerId,
        name,
        baseUrl,
        model,
        apiKey,
      });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : '保存失败，草稿已保留，请重试');
    } finally {
      setSaving(false);
    }
  }

  const canSave = result?.ok === true && !testing && !saving;

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.flex}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.topRow}>
            <Pressable style={styles.backButton} onPress={controller.closeConfig} accessibilityLabel="返回">
              <Text style={styles.backText}>‹ 返回</Text>
            </Pressable>
            <View style={styles.flex}>
              <Text style={styles.eyebrow}>CUSTOM MODEL</Text>
              <Text style={styles.title}>{existing ? '编辑自有模型' : '配置自有模型'}</Text>
            </View>
            <Text style={styles.stepPill}>P0</Text>
          </View>

          <Text style={styles.lead}>
            用你的 Key 连接云端模型，或接入本地 Ollama。请求由设备端直连服务商 / 本机，不经过 YAI 服务端、不扣平台额度；密钥只保存在本机。若已设置人设，人设文本会随请求发给你配置的服务商（不包含 Key）。
          </Text>

          <Text style={styles.label}>服务商（5 个入口）</Text>
          <View style={styles.chips}>
            {PROVIDER_PRESETS.map((item) => (
              <Chip key={item.id} label={item.label} active={item.id === providerId} onPress={() => selectProvider(item.id)} />
            ))}
          </View>

          <Text style={styles.label}>显示名称</Text>
          <TextInput
            style={[styles.input, fieldError('name') && styles.inputError]}
            value={name}
            onChangeText={(value) => editField(setName, value)}
            placeholder="例如：我的 DeepSeek"
            placeholderTextColor={tokens.text.disabled}
            autoCapitalize="none"
          />
          {fieldError('name') ? <Text style={styles.error}>{fieldError('name')}</Text> : null}

          <Text style={styles.label}>Base URL</Text>
          <TextInput
            style={[styles.input, fieldError('baseUrl') && styles.inputError]}
            value={baseUrl}
            onChangeText={(value) => editField(setBaseUrl, value)}
            placeholder="https://api.example.com/v1"
            placeholderTextColor={tokens.text.disabled}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          {fieldError('baseUrl') ? <Text style={styles.error}>{fieldError('baseUrl')}</Text> : null}

          <Text style={styles.label}>
            API Key{keyRequired ? '（必填）' : '（本地服务可留空）'}
          </Text>
          <View style={styles.keyRow}>
            <TextInput
              style={[styles.input, styles.keyInput, fieldError('apiKey') && styles.inputError]}
              value={apiKey}
              onChangeText={(value) => editField(setApiKey, value)}
              placeholder={existing ? '已保存，留空保持不变（不显示明文）' : preset.keyHint}
              placeholderTextColor={tokens.text.disabled}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry={!showKey}
            />
            <Pressable style={styles.keyToggle} onPress={() => setShowKey((value) => !value)}>
              <Text style={styles.keyToggleText}>{showKey ? '隐藏' : '显示'}</Text>
            </Pressable>
          </View>
          {fieldError('apiKey') ? <Text style={styles.error}>{fieldError('apiKey')}</Text> : null}
          {existing ? (
            <Text style={styles.hint}>已保存的 Key 不会回显；如需更换请直接输入新 Key。不提供查看已保存明文 Key 的入口。</Text>
          ) : null}

          <Text style={styles.label}>模型名称</Text>
          <TextInput
            style={[styles.input, fieldError('model') && styles.inputError]}
            value={model}
            onChangeText={(value) => editField(setModel, value)}
            placeholder="例如：deepseek-chat"
            placeholderTextColor={tokens.text.disabled}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {fieldError('model') ? <Text style={styles.error}>{fieldError('model')}</Text> : null}

          <View style={styles.hintBox}>
            <Text style={styles.hintText}>
              密钥不会出现在对话、日志、导出包或云同步中；仅保存在本机 Keychain / Keystore（yai.byok.key.&lt;modelId&gt;）；删除模型即删除密钥。
            </Text>
          </View>

          <Button
            title="测试连接"
            variant="secondary"
            loading={testing}
            disabled={testing}
            onPress={() => void handleTest()}
            style={styles.testButton}
          />

          {testing ? (
            <View style={[styles.statusBox, styles.statusTesting]}>
              <ActivityIndicator size="small" color={tokens.accent.primary} />
              <View style={styles.flex}>
                <Text style={styles.statusTitle}>正在测试连接…</Text>
                <Text style={styles.statusSub}>校验 Base URL、Key 与模型名称（超时 10 秒）</Text>
              </View>
            </View>
          ) : null}
          {!testing && result ? (
            <View style={[styles.statusBox, result.ok ? styles.statusSuccess : styles.statusError]}>
              <Text style={[styles.statusTitle, result.ok ? styles.okText : styles.error]}>
                {result.ok ? '连接成功' : '连接失败'}
              </Text>
              <Text style={styles.statusSub}>
                {result.ok
                  ? `${result.message}${result.latencyMs !== undefined && !result.message.includes('延迟') ? `（延迟 ${result.latencyMs}ms）` : ''}`
                  : result.message}
              </Text>
            </View>
          ) : null}

          {saveError ? <Text style={styles.error}>{saveError}</Text> : null}

          <Button
            title="保存并使用"
            disabled={!canSave}
            loading={saving}
            onPress={() => void handleSave()}
            style={styles.saveButton}
          />
          <Text style={styles.footnote}>
            仅测试连接成功后才可保存。保存后写入模型列表、设为当前模型并回到对话页（若当前会话已有消息，会插入「已切换…，上下文保留」提示）。P0 支持文本对话；不支持上传模型权重。
          </Text>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

function createStyles(t: ThemeTokens, fs: (n: number) => number) {
  return StyleSheet.create({
  root: { flex: 1, backgroundColor: t.bg.canvas },
  flex: { flex: 1 },
  scroll: { paddingTop: 58, paddingHorizontal: spacing.lg, paddingBottom: 40, gap: spacing.sm },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.xs },
  backButton: { paddingVertical: 6, paddingRight: 8 },
  backText: { fontSize: fs(14), color: t.accent.primary, fontWeight: '600' },
  eyebrow: { fontSize: fs(10), letterSpacing: 1.2, color: t.accent.primary, fontWeight: '700' },
  title: { fontSize: fs(22), fontWeight: '700', color: t.text.primary },
  stepPill: {
    fontSize: fs(11),
    color: t.accent.primary,
    fontWeight: '700',
    backgroundColor: t.accent.soft,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  lead: { fontSize: fs(13), color: t.text.tertiary, lineHeight: fs(20), marginBottom: spacing.xs },
  label: { fontSize: fs(13), fontWeight: '600', color: t.text.primary, marginTop: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: {
    borderWidth: 1,
    borderColor: t.border.default,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: fs(14),
    color: t.text.primary,
    backgroundColor: t.bg.surface,
  },
  inputError: { borderColor: t.status.danger },
  keyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  keyInput: { flex: 1 },
  keyToggle: {
    borderWidth: 1,
    borderColor: t.border.default,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 10,
    backgroundColor: t.bg.surface,
  },
  keyToggleText: { fontSize: fs(12), color: t.accent.primary, fontWeight: '600' },
  error: { fontSize: fs(12), color: t.status.danger, lineHeight: fs(17) },
  okText: { color: t.accent.primary },
  hint: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(16) },
  hintBox: {
    backgroundColor: t.bg.subtle,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: t.border.default,
    padding: spacing.md,
    marginTop: 6,
  },
  hintText: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(17) },
  testButton: { marginTop: spacing.sm },
  statusBox: {
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    gap: 3,
    marginTop: spacing.xs,
  },
  statusTesting: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: t.bg.surface,
    borderColor: t.border.default,
  },
  statusSuccess: { backgroundColor: t.accent.soft, borderColor: t.status.success },
  statusError: { backgroundColor: t.status.dangerSoft, borderColor: t.status.danger },
  statusTitle: { fontSize: fs(13), fontWeight: '700', color: t.text.primary },
  statusSub: { fontSize: fs(12), color: t.text.tertiary, lineHeight: fs(18) },
  saveButton: { marginTop: spacing.sm },
  footnote: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(17) },
  });
}
