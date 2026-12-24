import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import {
  BUILTIN_MODELS,
  PROVIDER_PRESETS,
  getProviderPreset,
  type ByokFieldError,
  type ByokTestResult,
  type ProviderId,
} from '@yai/shared';
import { API_BASE_URL } from './src/config/api';
import { testConnectionOnDevice } from './src/providers/directClient';

type HealthState = { status: 'idle' | 'loading' | 'ok' | 'error'; message?: string };

const initialPreset = getProviderPreset('deepseek');

export default function App() {
  const [health, setHealth] = useState<HealthState>({ status: 'idle' });

  const [providerId, setProviderId] = useState<ProviderId>('deepseek');
  const [name, setName] = useState(initialPreset.defaultName);
  const [baseUrl, setBaseUrl] = useState(initialPreset.defaultBaseUrl);
  const [model, setModel] = useState(initialPreset.defaultModel);
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<ByokTestResult | null>(null);

  function selectProvider(id: ProviderId) {
    const preset = getProviderPreset(id);
    setProviderId(id);
    setName(preset.defaultName);
    setBaseUrl(preset.defaultBaseUrl);
    setModel(preset.defaultModel);
    setApiKey('');
    setResult(null);
  }

  function editField(setter: (value: string) => void, value: string) {
    setter(value);
    // 任一字段变化都会清除上一次测试结果（AC-B02 / FR-05）
    setResult(null);
  }

  async function checkHealth() {
    setHealth({ status: 'loading' });
    try {
      const response = await fetch(`${API_BASE_URL}/healthz`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as { modelMode?: string };
      setHealth({ status: 'ok', message: `服务正常 · 模型模式：${data.modelMode ?? 'unknown'}` });
    } catch (error) {
      setHealth({
        status: 'error',
        message: error instanceof Error ? error.message : '无法连接服务端，请检查 EXPO_PUBLIC_API_BASE_URL',
      });
    }
  }

  async function handleTest() {
    setTesting(true);
    setResult(null);
    try {
      const next = await testConnectionOnDevice({ providerId, name, baseUrl, model, apiKey });
      setResult(next);
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : '测试失败，请重试' });
    } finally {
      setTesting(false);
    }
  }

  function fieldError(field: ByokFieldError['field']): string | undefined {
    return result?.fieldErrors?.find((item) => item.field === field)?.message;
  }

  const preset = getProviderPreset(providerId);

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>YAI-AGENT / MVP SCAFFOLD</Text>
        <Text style={styles.title}>把一件事，交给它完成。</Text>
        <Text style={styles.subtitle}>内置模型开箱即用，自有模型直连且密钥只留在本机。</Text>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>服务端连通性</Text>
          <Text style={styles.hint}>{API_BASE_URL}</Text>
          <Pressable style={styles.buttonSecondary} onPress={checkHealth} disabled={health.status === 'loading'}>
            {health.status === 'loading' ? (
              <ActivityIndicator size="small" color="#1f6f5c" />
            ) : (
              <Text style={styles.buttonSecondaryText}>检查服务端</Text>
            )}
          </Pressable>
          {health.message ? (
            <Text style={health.status === 'ok' ? styles.ok : styles.error}>{health.message}</Text>
          ) : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>内置模型（服务端路由，扣额度）</Text>
          {BUILTIN_MODELS.map((item) => (
            <View key={item.id} style={styles.row}>
              <View style={styles.rowMain}>
                <Text style={styles.rowTitle}>
                  {item.name}
                  {item.default ? ' · 默认' : ''}
                </Text>
                <Text style={styles.hint}>{item.description}</Text>
              </View>
              <Text style={styles.pill}>约 {item.estimate.min}–{item.estimate.max} 点</Text>
            </View>
          ))}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>自有模型 · 设备端直连测试</Text>
          <Text style={styles.hint}>
            请求从手机直接发往服务商或本机 Ollama，不经过 YAI 服务端、不扣平台额度；密钥不进入日志与导出包。
          </Text>

          <Text style={styles.label}>服务商</Text>
          <View style={styles.chips}>
            {PROVIDER_PRESETS.map((item) => (
              <Pressable
                key={item.id}
                onPress={() => selectProvider(item.id)}
                style={[styles.chip, item.id === providerId && styles.chipActive]}
              >
                <Text style={[styles.chipText, item.id === providerId && styles.chipTextActive]}>{item.label}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>显示名称</Text>
          <TextInput
            style={[styles.input, fieldError('name') && styles.inputError]}
            value={name}
            onChangeText={(value) => editField(setName, value)}
            placeholder="例如：我的 DeepSeek"
            autoCapitalize="none"
          />
          {fieldError('name') ? <Text style={styles.error}>{fieldError('name')}</Text> : null}

          <Text style={styles.label}>Base URL</Text>
          <TextInput
            style={[styles.input, fieldError('baseUrl') && styles.inputError]}
            value={baseUrl}
            onChangeText={(value) => editField(setBaseUrl, value)}
            placeholder="https://api.example.com/v1"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          {fieldError('baseUrl') ? <Text style={styles.error}>{fieldError('baseUrl')}</Text> : null}

          <Text style={styles.label}>模型名称</Text>
          <TextInput
            style={[styles.input, fieldError('model') && styles.inputError]}
            value={model}
            onChangeText={(value) => editField(setModel, value)}
            placeholder="例如：deepseek-chat"
            autoCapitalize="none"
            autoCorrect={false}
          />
          {fieldError('model') ? <Text style={styles.error}>{fieldError('model')}</Text> : null}

          <Text style={styles.label}>
            API Key{preset.keyRequired ? '（必填）' : '（本地服务可留空）'}
          </Text>
          <View style={styles.keyRow}>
            <TextInput
              style={[styles.input, styles.keyInput, fieldError('apiKey') && styles.inputError]}
              value={apiKey}
              onChangeText={(value) => editField(setApiKey, value)}
              placeholder={preset.keyHint}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry={!showKey}
            />
            <Pressable style={styles.keyToggle} onPress={() => setShowKey((value) => !value)}>
              <Text style={styles.keyToggleText}>{showKey ? '隐藏' : '显示'}</Text>
            </Pressable>
          </View>
          {fieldError('apiKey') ? <Text style={styles.error}>{fieldError('apiKey')}</Text> : null}

          <Pressable style={[styles.button, testing && styles.buttonDisabled]} onPress={handleTest} disabled={testing}>
            {testing ? <ActivityIndicator size="small" color="#ffffff" /> : <Text style={styles.buttonText}>测试连接</Text>}
          </Pressable>

          {result ? (
            <Text style={result.ok ? styles.ok : styles.error}>
              {result.ok ? `${result.message}（延迟 ${result.latencyMs ?? '-'}ms）` : result.message}
            </Text>
          ) : null}
          <Text style={styles.hint}>
            通过测试后由 App 调用 src/security/keyStore.ts 将 Key 写入 Keychain / Keystore；本页仅做连接验证。
          </Text>
        </View>

        <Text style={styles.footer}>YAI-Agent MVP v1.0 · 脚手架仅覆盖服务端连通与 BYOK 连接测试</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#f5f5f2' },
  content: { padding: 20, paddingTop: 64, paddingBottom: 48, gap: 16 },
  eyebrow: { fontSize: 12, letterSpacing: 1.2, color: '#1f6f5c', fontWeight: '600' },
  title: { fontSize: 28, fontWeight: '700', color: '#1c1c1a' },
  subtitle: { fontSize: 14, color: '#6b6b66', lineHeight: 20 },
  card: { backgroundColor: '#ffffff', borderRadius: 16, padding: 16, gap: 8, borderWidth: 1, borderColor: '#e4e4de' },
  cardTitle: { fontSize: 16, fontWeight: '600', color: '#1c1c1a' },
  hint: { fontSize: 12, color: '#6b6b66', lineHeight: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  rowMain: { flex: 1 },
  rowTitle: { fontSize: 14, fontWeight: '600', color: '#1c1c1a' },
  pill: { fontSize: 11, color: '#1f6f5c', backgroundColor: '#eef4f1', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, overflow: 'hidden' },
  label: { fontSize: 13, fontWeight: '600', color: '#1c1c1a', marginTop: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: '#e4e4de', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  chipActive: { backgroundColor: '#1f6f5c', borderColor: '#1f6f5c' },
  chipText: { fontSize: 12, color: '#1c1c1a' },
  chipTextActive: { color: '#ffffff' },
  input: { borderWidth: 1, borderColor: '#e4e4de', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: '#1c1c1a', backgroundColor: '#fafaf7' },
  inputError: { borderColor: '#c0392b' },
  keyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  keyInput: { flex: 1 },
  keyToggle: { paddingHorizontal: 10, paddingVertical: 8 },
  keyToggleText: { fontSize: 13, color: '#1f6f5c', fontWeight: '600' },
  button: { backgroundColor: '#1f6f5c', borderRadius: 12, paddingVertical: 12, alignItems: 'center', marginTop: 8 },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: '#ffffff', fontSize: 15, fontWeight: '600' },
  buttonSecondary: { borderWidth: 1, borderColor: '#1f6f5c', borderRadius: 10, paddingVertical: 8, alignItems: 'center' },
  buttonSecondaryText: { color: '#1f6f5c', fontSize: 14, fontWeight: '600' },
  ok: { fontSize: 13, color: '#1f6f5c', lineHeight: 18 },
  error: { fontSize: 13, color: '#c0392b', lineHeight: 18 },
  footer: { fontSize: 12, color: '#6b6b66', textAlign: 'center', marginTop: 8 },
});
