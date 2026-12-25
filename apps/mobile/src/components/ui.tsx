import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { BRAND_COVER, radius, spacing, useTheme, useThemedStyles, type ThemeTokens } from '../theme';

const TOP_INSET = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) + 8 : 54;

export function Screen({
  children,
  dark = false,
  scroll = true,
  contentStyle,
}: {
  children: ReactNode;
  dark?: boolean;
  scroll?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const inner = <View style={[styles.screenContent, !scroll && styles.flex, contentStyle]}>{children}</View>;
  return (
    <View style={[styles.screen, dark && styles.screenDark]}>
      {scroll ? (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {inner}
        </ScrollView>
      ) : (
        <View style={styles.flex}>{inner}</View>
      )}
    </View>
  );
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  style,
  textStyle,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'light' | 'lightGhost';
  size?: 'md' | 'sm';
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const isDisabled = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.button,
        size === 'sm' && styles.buttonSm,
        variant === 'primary' && styles.buttonPrimary,
        variant === 'secondary' && styles.buttonSecondary,
        variant === 'ghost' && styles.buttonGhost,
        variant === 'danger' && styles.buttonDanger,
        variant === 'light' && styles.buttonLight,
        variant === 'lightGhost' && styles.buttonLightGhost,
        isDisabled && styles.buttonDisabled,
        pressed && !isDisabled && styles.buttonPressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={
            variant === 'light'
              ? BRAND_COVER.onAccent
              : variant === 'lightGhost'
                ? BRAND_COVER.text
                : variant === 'primary' || variant === 'danger'
                  ? tokens.accent.onAccent
                  : tokens.accent.primary
          }
        />
      ) : (
        <Text
          style={[
            styles.buttonText,
            size === 'sm' && styles.buttonTextSm,
            variant === 'primary' && styles.buttonTextPrimary,
            variant === 'secondary' && styles.buttonTextSecondary,
            variant === 'ghost' && styles.buttonTextGhost,
            variant === 'danger' && styles.buttonTextPrimary,
            variant === 'light' && styles.buttonTextLight,
            variant === 'lightGhost' && styles.buttonTextLightGhost,
            textStyle,
          ]}
        >
          {title}
        </Text>
      )}
    </Pressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Badge({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'neutral' | 'primary' | 'amber' | 'blue' | 'danger';
}) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View
      style={[
        styles.badge,
        tone === 'primary' && styles.badgePrimary,
        tone === 'amber' && styles.badgeAmber,
        tone === 'blue' && styles.badgeBlue,
        tone === 'danger' && styles.badgeDanger,
      ]}
    >
      <Text
        style={[
          styles.badgeText,
          tone === 'primary' && styles.badgeTextPrimary,
          tone === 'amber' && styles.badgeTextAmber,
          tone === 'blue' && styles.badgeTextBlue,
          tone === 'danger' && styles.badgeTextDanger,
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

export function Chip({
  label,
  active = false,
  disabled = false,
  onPress,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={[styles.chip, active && styles.chipActive, disabled && styles.chipDisabled]}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

export function ProgressBar({ percent, tone = 'primary' }: { percent: number; tone?: 'primary' | 'amber' | 'danger' }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  const width = `${Math.max(0, Math.min(100, percent))}%` as `${number}%`;
  return (
    <View style={styles.progressTrack}>
      <View
        style={[
          styles.progressFill,
          tone === 'amber' && { backgroundColor: tokens.status.warning },
          tone === 'danger' && { backgroundColor: tokens.status.danger },
          { width },
        ]}
      />
    </View>
  );
}

export function SectionLabel({ title, hint }: { title: string; hint?: string }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.sectionLabel}>
      <Text style={styles.sectionLabelText}>{title}</Text>
      {hint ? <Text style={styles.sectionLabelHint}>{hint}</Text> : null}
    </View>
  );
}

export function Sheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.sheetRoot}>
        <Pressable style={styles.sheetBackdrop} onPress={onClose} accessibilityLabel="关闭浮层" />
        <View style={styles.sheetCard}>
          <View style={styles.sheetHandle} />
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>{title}</Text>
            <Pressable onPress={onClose} style={styles.closeButton} accessibilityLabel="关闭">
              <Text style={styles.closeButtonText}>×</Text>
            </Pressable>
          </View>
          <ScrollView style={styles.sheetBody} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export function ConfirmDialog({
  visible,
  title,
  message,
  confirmText = '确认',
  cancelText = '取消',
  danger = false,
  loading = false,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <View style={styles.dialogRoot}>
        <Pressable style={styles.dialogBackdrop} onPress={onCancel} accessibilityLabel="取消" />
        <View style={styles.dialogCard}>
          <Text style={styles.dialogTitle}>{title}</Text>
          <Text style={styles.dialogMessage}>{message}</Text>
          <View style={styles.dialogActions}>
            <Button title={cancelText} variant="secondary" size="sm" onPress={onCancel} style={styles.dialogButton} />
            <Button
              title={confirmText}
              variant={danger ? 'danger' : 'primary'}
              size="sm"
              loading={loading}
              onPress={onConfirm}
              style={styles.dialogButton}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function Toast({ message, kind = 'ok' }: { message: string; kind?: 'ok' | 'warn' }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View pointerEvents="none" style={styles.toastWrap}>
      <View style={[styles.toast, kind === 'warn' && styles.toastWarn]}>
        <Text style={styles.toastText}>{message}</Text>
      </View>
    </View>
  );
}

export function EmptyHint({ text }: { text: string }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  return <Text style={styles.emptyHint}>{text}</Text>;
}

export function ErrorText({ text }: { text: string }) {
  const { tokens } = useTheme();
  const styles = useThemedStyles(createStyles);
  return <Text style={styles.errorText}>{text}</Text>;
}

function createStyles(t: ThemeTokens, fs: (n: number) => number) {
  return StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: t.bg.canvas },
  screenDark: { backgroundColor: BRAND_COVER.background },
  scrollContent: { flexGrow: 1 },
  screenContent: { paddingTop: TOP_INSET, paddingHorizontal: spacing.lg, paddingBottom: 24 },
  button: {
    borderRadius: radius.md,
    paddingVertical: 12,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  buttonSm: { paddingVertical: 8, paddingHorizontal: spacing.md, minHeight: 36 },
  buttonPrimary: { backgroundColor: t.accent.primary },
  buttonSecondary: { borderWidth: 1, borderColor: t.accent.primary, backgroundColor: 'transparent' },
  buttonGhost: { backgroundColor: 'transparent' },
  buttonDanger: { backgroundColor: t.status.danger },
  buttonLight: { backgroundColor: BRAND_COVER.text },
  buttonLightGhost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: BRAND_COVER.border },
  buttonDisabled: { opacity: 0.5 },
  buttonPressed: { opacity: 0.8 },
  buttonText: { fontSize: fs(15), fontWeight: '600', color: t.accent.onAccent },
  buttonTextSm: { fontSize: fs(13) },
  buttonTextPrimary: { color: t.accent.onAccent },
  buttonTextSecondary: { color: t.accent.primary },
  buttonTextGhost: { color: t.accent.primary },
  buttonTextLight: { color: BRAND_COVER.onAccent },
  buttonTextLightGhost: { color: BRAND_COVER.text },
  card: {
    backgroundColor: t.bg.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: t.border.default,
    gap: spacing.sm,
  },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: t.bg.subtle,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: t.border.default,
  },
  badgePrimary: { backgroundColor: t.accent.soft, borderColor: t.accent.soft },
  badgeAmber: { backgroundColor: t.status.warningSoft, borderColor: t.status.warningSoft },
  badgeBlue: { backgroundColor: t.status.infoSoft, borderColor: t.status.infoSoft },
  badgeDanger: { backgroundColor: t.status.dangerSoft, borderColor: t.status.dangerSoft },
  badgeText: { fontSize: fs(11), color: t.text.tertiary, fontWeight: '600' },
  badgeTextPrimary: { color: t.accent.primary },
  badgeTextAmber: { color: t.status.warning },
  badgeTextBlue: { color: t.status.info },
  badgeTextDanger: { color: t.status.danger },
  chip: {
    borderWidth: 1,
    borderColor: t.border.default,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: t.bg.surface,
  },
  chipActive: { backgroundColor: t.accent.primary, borderColor: t.accent.primary },
  chipDisabled: { opacity: 0.5 },
  chipText: { fontSize: fs(12), color: t.text.primary },
  chipTextActive: { color: t.accent.onAccent, fontWeight: '600' },
  progressTrack: {
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: t.border.default,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: t.accent.primary, borderRadius: radius.pill },
  sectionLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  sectionLabelText: { fontSize: fs(13), fontWeight: '700', color: t.text.tertiary, letterSpacing: 0.4 },
  sectionLabelHint: { fontSize: fs(11), color: t.text.tertiary },
  sheetRoot: { flex: 1, justifyContent: 'flex-end' },
  sheetBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: t.overlay.backdrop },
  sheetCard: {
    backgroundColor: t.bg.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: 28,
    maxHeight: '84%',
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: t.border.default,
    marginBottom: spacing.sm,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm },
  sheetTitle: { fontSize: fs(17), fontWeight: '700', color: t.text.primary, flex: 1 },
  closeButton: { padding: 6 },
  closeButtonText: { fontSize: fs(22), color: t.text.tertiary, lineHeight: fs(24) },
  sheetBody: { flexGrow: 0, flexShrink: 1 },
  dialogRoot: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  dialogBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: t.overlay.backdrop },
  dialogCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: t.bg.surface,
    borderRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.md,
  },
  dialogTitle: { fontSize: fs(18), fontWeight: '700', color: t.text.primary },
  dialogMessage: { fontSize: fs(14), color: t.text.tertiary, lineHeight: fs(21) },
  dialogActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  dialogButton: { flex: 1 },
  toastWrap: { position: 'absolute', left: 0, right: 0, bottom: 92, alignItems: 'center', paddingHorizontal: spacing.lg },
  toast: {
    backgroundColor: t.code.background,
    borderRadius: radius.pill,
    paddingVertical: 10,
    paddingHorizontal: spacing.lg,
    maxWidth: '100%',
  },
  toastWarn: { backgroundColor: t.status.danger },
  toastText: { color: t.accent.onAccent, fontSize: fs(13), textAlign: 'center' },
  emptyHint: { fontSize: fs(13), color: t.text.tertiary, lineHeight: fs(20) },
  errorText: { fontSize: fs(12), color: t.status.danger, lineHeight: fs(17) },
  });
}
