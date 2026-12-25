import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  AuthCodeRequestSchema,
  AuthVerifyRequestSchema,
  type AuthChannel,
} from '@yai/shared';
import { ApiError } from '../api/errors';
import type { AppController } from '../hooks/useAppController';
import { radius, spacing, useTheme, useThemedStyles, type ThemeTokens } from '../theme';
import { Button, Chip, Screen } from '../components/ui';

export function LoginScreen({ controller }: { controller: AppController }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [channel, setChannel] = useState<AuthChannel>('phone');
  const [target, setTarget] = useState('');
  const [code, setCode] = useState('');
  const [requesting, setRequesting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [expiresIn, setExpiresIn] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (countdown <= 0) return undefined;
    const timer = setTimeout(() => setCountdown((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  function validateTargetOnly(): string | null {
    const parsed = AuthCodeRequestSchema.safeParse({ channel, target: target.trim() });
    if (!parsed.success) {
      return parsed.error.issues[0]?.message ?? '请检查手机号或邮箱格式';
    }
    return null;
  }

  async function handleRequestCode() {
    if (requesting) return;
    setError(null);
    setNotice(null);
    const validation = validateTargetOnly();
    if (validation) {
      setError(validation);
      return;
    }
    setRequesting(true);
    try {
      const response = await controller.requestLoginCode({ channel, target: target.trim() });
      setCountdown(response.resendAfterSeconds);
      setExpiresIn(response.expiresInSeconds);
      setDevCode(response.devCode ?? null);
      setNotice(`验证码已发送，${Math.round(response.expiresInSeconds / 60)} 分钟内有效`);
      if (response.devCode) setCode(response.devCode);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        if (err.retryAfterSeconds) setCountdown(err.retryAfterSeconds);
      } else {
        setError(err instanceof Error ? err.message : '验证码发送失败，请重试');
      }
    } finally {
      setRequesting(false);
    }
  }

  async function handleVerify() {
    if (verifying) return;
    setError(null);
    const parsed = AuthVerifyRequestSchema.safeParse({ channel, target: target.trim(), code: code.trim() });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? '请填写正确的验证码');
      return;
    }
    setVerifying(true);
    try {
      await controller.verifyLoginCode(parsed.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : '登录失败，请重试');
    } finally {
      setVerifying(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen contentStyle={styles.content}>
        <View style={styles.topRow}>
          <View>
            <Text style={styles.eyebrow}>SIGN IN</Text>
            <Text style={styles.title}>登录 / 注册</Text>
          </View>
          <Pressable onPress={controller.closeLogin} style={styles.closeButton}>
            <Text style={styles.closeText}>稍后登录</Text>
          </Pressable>
        </View>
        <Text style={styles.subtitle}>
          使用手机号或邮箱验证码登录。游客可先体验 1 次内置通用对话；保存与同步历史、使用研究 / 文档助手、自有模型、上传文件与购买 Pro 需登录；自有模型密钥始终只保存在本机。
        </Text>
        {controller.login?.reason ? (
          <View style={styles.reasonBox}>
            <Text style={styles.reasonText}>{controller.login.reason}</Text>
          </View>
        ) : null}

        <View style={styles.form}>
          <Text style={styles.label}>登录方式</Text>
          <View style={styles.channels}>
            <Chip
              label="手机号"
              active={channel === 'phone'}
              onPress={() => {
                setChannel('phone');
                setCode('');
                setError(null);
              }}
            />
            <Chip
              label="邮箱"
              active={channel === 'email'}
              onPress={() => {
                setChannel('email');
                setCode('');
                setError(null);
              }}
            />
          </View>

          <Text style={styles.label}>{channel === 'phone' ? '手机号' : '邮箱'}</Text>
          <TextInput
            style={styles.input}
            value={target}
            onChangeText={(value) => {
              setTarget(value);
              setError(null);
            }}
            placeholder={channel === 'phone' ? '例如 +8613800000000' : 'name@example.com'}
            placeholderTextColor={tokens.text.disabled}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType={channel === 'phone' ? 'phone-pad' : 'email-address'}
          />

          <Text style={styles.label}>验证码</Text>
          <View style={styles.codeRow}>
            <TextInput
              style={[styles.input, styles.codeInput]}
              value={code}
              onChangeText={(value) => {
                setCode(value.replace(/[^0-9]/g, '').slice(0, 6));
                setError(null);
              }}
              placeholder="6 位数字"
              placeholderTextColor={tokens.text.disabled}
              keyboardType="number-pad"
              maxLength={6}
            />
            <Button
              title={countdown > 0 ? `${countdown}s 后重发` : '获取验证码'}
              variant="secondary"
              size="sm"
              loading={requesting}
              disabled={countdown > 0 || requesting}
              onPress={() => void handleRequestCode()}
            />
          </View>

          {notice ? <Text style={styles.notice}>{notice}</Text> : null}
          {devCode ? (
            <View style={styles.devBox}>
              <Text style={styles.devText}>
                本地联调验证码：{devCode}（仅非生产环境返回，已自动填入）
              </Text>
            </View>
          ) : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Button
            title="登录"
            loading={verifying}
            disabled={verifying || code.length !== 6}
            onPress={() => void handleVerify()}
            style={styles.submit}
          />
          <Button title="暂不登录，继续体验" variant="ghost" size="sm" onPress={controller.closeLogin} />
        </View>

        <View style={styles.noteBox}>
          <Text style={styles.noteTitle}>游客说明</Text>
          <Text style={styles.noteText}>
            · 未登录可以体验 1 次内置通用对话并浏览启动 / 模型 / 我的；研究 / 文档助手、上传文件、保存同步历史、自有模型与购买 Pro 前需要验证码登录。
          </Text>
          <Text style={styles.noteText}>· 登录后会话文本同步到账号用于历史；密钥、请求头与原始 Key 永不进入同步。</Text>
          <Text style={styles.noteText}>· BYOK 永久免费；退出登录或删除全部本地数据会清除本机会话令牌。</Text>
        </View>
        {expiresIn ? <Text style={styles.expires}>验证码有效期 {expiresIn} 秒，请勿泄露给他人。</Text> : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}

function createStyles(t: ThemeTokens, fs: (n: number) => number) {
  return StyleSheet.create({
  root: { flex: 1, backgroundColor: t.bg.canvas },
  content: { gap: spacing.md, paddingBottom: 32 },
  topRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  eyebrow: { fontSize: fs(11), letterSpacing: 1.2, color: t.accent.primary, fontWeight: '700' },
  title: { fontSize: fs(26), fontWeight: '700', color: t.text.primary, marginTop: 2 },
  closeButton: { paddingHorizontal: 10, paddingVertical: 6 },
  closeText: { fontSize: fs(13), color: t.accent.primary, fontWeight: '600' },
  subtitle: { fontSize: fs(13), color: t.text.tertiary, lineHeight: fs(20) },
  reasonBox: {
    backgroundColor: t.status.warningSoft,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: t.border.default,
  },
  reasonText: { fontSize: fs(12), color: t.status.warning, lineHeight: fs(18) },
  form: {
    backgroundColor: t.bg.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: t.border.default,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  label: { fontSize: fs(12), fontWeight: '700', color: t.text.primary, marginTop: 4 },
  channels: { flexDirection: 'row', gap: spacing.sm },
  input: {
    borderWidth: 1,
    borderColor: t.border.default,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: fs(14),
    color: t.text.primary,
    backgroundColor: t.bg.subtle,
  },
  codeRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  codeInput: { flex: 1 },
  notice: { fontSize: fs(12), color: t.accent.primary, lineHeight: fs(18) },
  devBox: { backgroundColor: t.accent.soft, borderRadius: radius.md, padding: spacing.md },
  devText: { fontSize: fs(12), color: t.accent.strong, lineHeight: fs(18) },
  error: { fontSize: fs(12), color: t.status.danger, lineHeight: fs(18) },
  submit: { marginTop: spacing.xs },
  noteBox: {
    backgroundColor: t.bg.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: t.border.default,
    padding: spacing.md,
    gap: 4,
  },
  noteTitle: { fontSize: fs(12), fontWeight: '700', color: t.text.primary },
  noteText: { fontSize: fs(11), color: t.text.tertiary, lineHeight: fs(17) },
  expires: { fontSize: fs(11), color: t.text.tertiary, textAlign: 'center' },
  });
}
