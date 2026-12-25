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
import { colors, radius, spacing } from '../theme';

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
          color={variant === 'primary' || variant === 'danger' || variant === 'light' ? colors.white : colors.primary}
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
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Badge({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'neutral' | 'primary' | 'amber' | 'blue' | 'danger';
}) {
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
  const width = `${Math.max(0, Math.min(100, percent))}%` as `${number}%`;
  return (
    <View style={styles.progressTrack}>
      <View
        style={[
          styles.progressFill,
          tone === 'amber' && { backgroundColor: colors.amber },
          tone === 'danger' && { backgroundColor: colors.danger },
          { width },
        ]}
      />
    </View>
  );
}

export function SectionLabel({ title, hint }: { title: string; hint?: string }) {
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
  return (
    <View pointerEvents="none" style={styles.toastWrap}>
      <View style={[styles.toast, kind === 'warn' && styles.toastWarn]}>
        <Text style={styles.toastText}>{message}</Text>
      </View>
    </View>
  );
}

export function EmptyHint({ text }: { text: string }) {
  return <Text style={styles.emptyHint}>{text}</Text>;
}

export function ErrorText({ text }: { text: string }) {
  return <Text style={styles.errorText}>{text}</Text>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.bg },
  screenDark: { backgroundColor: colors.primaryDark },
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
  buttonPrimary: { backgroundColor: colors.primary },
  buttonSecondary: { borderWidth: 1, borderColor: colors.primary, backgroundColor: 'transparent' },
  buttonGhost: { backgroundColor: 'transparent' },
  buttonDanger: { backgroundColor: colors.danger },
  buttonLight: { backgroundColor: colors.white },
  buttonLightGhost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.darkBorder },
  buttonDisabled: { opacity: 0.5 },
  buttonPressed: { opacity: 0.8 },
  buttonText: { fontSize: 15, fontWeight: '600', color: colors.white },
  buttonTextSm: { fontSize: 13 },
  buttonTextPrimary: { color: colors.white },
  buttonTextSecondary: { color: colors.primary },
  buttonTextGhost: { color: colors.primary },
  buttonTextLight: { color: colors.primaryDark },
  buttonTextLightGhost: { color: colors.white },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: colors.border,
  },
  badgePrimary: { backgroundColor: colors.primarySoft, borderColor: colors.primarySoft },
  badgeAmber: { backgroundColor: colors.amberSoft, borderColor: colors.amberSoft },
  badgeBlue: { backgroundColor: colors.blueSoft, borderColor: colors.blueSoft },
  badgeDanger: { backgroundColor: colors.dangerSoft, borderColor: colors.dangerSoft },
  badgeText: { fontSize: 11, color: colors.muted, fontWeight: '600' },
  badgeTextPrimary: { color: colors.primary },
  badgeTextAmber: { color: colors.amber },
  badgeTextBlue: { color: colors.blue },
  badgeTextDanger: { color: colors.danger },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipDisabled: { opacity: 0.5 },
  chipText: { fontSize: 12, color: colors.ink },
  chipTextActive: { color: colors.white, fontWeight: '600' },
  progressTrack: {
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.border,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: colors.primary, borderRadius: radius.pill },
  sectionLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  sectionLabelText: { fontSize: 13, fontWeight: '700', color: colors.muted, letterSpacing: 0.4 },
  sectionLabelHint: { fontSize: 11, color: colors.muted },
  sheetRoot: { flex: 1, justifyContent: 'flex-end' },
  sheetBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(15,25,22,0.45)' },
  sheetCard: {
    backgroundColor: colors.surface,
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
    backgroundColor: colors.border,
    marginBottom: spacing.sm,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm },
  sheetTitle: { fontSize: 17, fontWeight: '700', color: colors.ink, flex: 1 },
  closeButton: { padding: 6 },
  closeButtonText: { fontSize: 22, color: colors.muted, lineHeight: 24 },
  sheetBody: { flexGrow: 0, flexShrink: 1 },
  dialogRoot: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  dialogBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(15,25,22,0.5)' },
  dialogCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.md,
  },
  dialogTitle: { fontSize: 18, fontWeight: '700', color: colors.ink },
  dialogMessage: { fontSize: 14, color: colors.muted, lineHeight: 21 },
  dialogActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  dialogButton: { flex: 1 },
  toastWrap: { position: 'absolute', left: 0, right: 0, bottom: 92, alignItems: 'center', paddingHorizontal: spacing.lg },
  toast: {
    backgroundColor: 'rgba(22,42,36,0.94)',
    borderRadius: radius.pill,
    paddingVertical: 10,
    paddingHorizontal: spacing.lg,
    maxWidth: '100%',
  },
  toastWarn: { backgroundColor: 'rgba(150,40,30,0.95)' },
  toastText: { color: colors.white, fontSize: 13, textAlign: 'center' },
  emptyHint: { fontSize: 13, color: colors.muted, lineHeight: 20 },
  errorText: { fontSize: 12, color: colors.danger, lineHeight: 17 },
});
