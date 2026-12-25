import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useAppController, type ScreenName } from './src/hooks/useAppController';
import {
  BRAND_COVER,
  ThemeProvider,
  radius,
  spacing,
  useTheme,
  useThemedStyles,
  type ThemeTokens,
} from './src/theme';
import { ConfirmDialog, Toast } from './src/components/ui';
import {
  AgentPickerSheet,
  ArtifactPreviewModal,
  ModelPickerSheet,
  QuotaSheet,
  SessionSheet,
  ShareSheet,
  SourceDetailModal,
  UpgradeSheet,
} from './src/components/sheets';
import { LaunchScreen } from './src/screens/LaunchScreen';
import { ChatScreen } from './src/screens/ChatScreen';
import { AgentsScreen } from './src/screens/AgentsScreen';
import { ModelsScreen } from './src/screens/ModelsScreen';
import { MeScreen } from './src/screens/MeScreen';
import { ConfigScreen } from './src/screens/ConfigScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { LedgerScreen } from './src/screens/LedgerScreen';
import { SharesScreen } from './src/screens/SharesScreen';
import { PersonalizationScreen } from './src/screens/PersonalizationScreen';
import { PersonaScreen } from './src/screens/PersonaScreen';
import { QuickCommandsScreen } from './src/screens/QuickCommandsScreen';
import { P1PlaceholderScreen } from './src/screens/P1PlaceholderScreen';

const TABS: Array<{ id: ScreenName; label: string; mark: string }> = [
  { id: 'chat', label: '对话', mark: '聊' },
  { id: 'agents', label: '智能体', mark: '智' },
  { id: 'models', label: '模型', mark: '模' },
  { id: 'me', label: '我的', mark: '我' },
];

export default function App() {
  return (
    <ThemeProvider>
      <AppShell />
    </ThemeProvider>
  );
}

function AppShell() {
  const controller = useAppController();
  const { screen, hydrated } = controller;
  const { tokens, resolved, ready, brandCover } = useTheme();
  const styles = useThemedStyles(createStyles);

  if (!hydrated || !ready) {
    return (
      <View style={styles.loading}>
        <StatusBar style="light" />
        <ActivityIndicator size="large" color={brandCover.accent} />
        <Text style={styles.loadingText}>正在加载本机数据…</Text>
      </View>
    );
  }

  const onBrandCover =
    screen === 'launch' &&
    !controller.personalizationPage &&
    !controller.accountPage &&
    !controller.configTarget &&
    !controller.login;

  return (
    <View style={styles.root}>
      <StatusBar style={onBrandCover ? 'light' : resolved.scheme === 'dark' ? 'light' : 'dark'} />
      <View style={styles.flex}>
        {screen === 'launch' ? <LaunchScreen controller={controller} /> : null}
        {screen === 'chat' ? <ChatScreen controller={controller} /> : null}
        {screen === 'agents' ? <AgentsScreen controller={controller} /> : null}
        {screen === 'models' ? <ModelsScreen controller={controller} /> : null}
        {screen === 'me' ? <MeScreen controller={controller} /> : null}
      </View>

      {screen !== 'launch' ? (
        <View style={styles.tabbar}>
          {TABS.map((tab) => {
            const active = screen === tab.id;
            return (
              <Pressable
                key={tab.id}
                style={styles.tabButton}
                onPress={() => controller.navigate(tab.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <View style={[styles.tabMark, active && styles.tabMarkActive]}>
                  <Text style={[styles.tabMarkText, active && styles.tabMarkTextActive]}>{tab.mark}</Text>
                </View>
                <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{tab.label}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {controller.accountPage === 'ledger' ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="auto">
          <LedgerScreen controller={controller} />
        </View>
      ) : null}

      {controller.accountPage === 'shares' ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="auto">
          <SharesScreen controller={controller} />
        </View>
      ) : null}

      {controller.personalizationPage === 'hub' ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="auto">
          <PersonalizationScreen controller={controller} />
        </View>
      ) : null}

      {controller.personalizationPage === 'persona' ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="auto">
          <PersonaScreen controller={controller} />
        </View>
      ) : null}

      {controller.personalizationPage === 'quickCommands' ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="auto">
          <QuickCommandsScreen controller={controller} />
        </View>
      ) : null}

      {controller.personalizationPage === 'p1' ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="auto">
          <P1PlaceholderScreen controller={controller} />
        </View>
      ) : null}

      <ModelPickerSheet controller={controller} />
      <AgentPickerSheet controller={controller} />
      <UpgradeSheet controller={controller} />
      <QuotaSheet controller={controller} />
      <SessionSheet controller={controller} />
      <ShareSheet controller={controller} />
      <SourceDetailModal controller={controller} />
      <ArtifactPreviewModal controller={controller} />

      {controller.configTarget ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="auto">
          <ConfigScreen key={controller.configTarget.modelId ?? 'new'} controller={controller} />
        </View>
      ) : null}

      {controller.login ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="auto">
          <LoginScreen key={controller.login.reason ?? 'login'} controller={controller} />
        </View>
      ) : null}

      <ConfirmDialog
        visible={Boolean(controller.confirm)}
        title={controller.confirm?.title ?? ''}
        message={controller.confirm?.message ?? ''}
        confirmText={controller.confirm?.confirmText}
        cancelText={controller.confirm?.cancelText}
        danger={controller.confirm?.danger}
        loading={controller.confirmBusy}
        onCancel={controller.closeConfirm}
        onConfirm={() => void controller.acceptConfirm()}
      />

      {controller.toast ? <Toast message={controller.toast.message} kind={controller.toast.kind} /> : null}
    </View>
  );
}

function createStyles(t: ThemeTokens, fs: (n: number) => number) {
  return StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1, backgroundColor: t.bg.canvas },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND_COVER.background,
    gap: spacing.md,
  },
  loadingText: { fontSize: fs(13), color: BRAND_COVER.textMuted },
  tabbar: {
    flexDirection: 'row',
    backgroundColor: t.bg.surface,
    borderTopWidth: 1,
    borderColor: t.border.default,
    paddingTop: 8,
    paddingBottom: 18,
    paddingHorizontal: spacing.sm,
  },
  tabButton: { flex: 1, alignItems: 'center', gap: 3 },
  tabMark: {
    width: 30,
    height: 26,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  tabMarkActive: { backgroundColor: t.accent.soft },
  tabMarkText: { fontSize: fs(12), fontWeight: '700', color: t.text.tertiary },
  tabMarkTextActive: { color: t.accent.primary },
  tabLabel: { fontSize: fs(11), color: t.text.tertiary },
  tabLabelActive: { color: t.accent.primary, fontWeight: '700' },
  });
}
