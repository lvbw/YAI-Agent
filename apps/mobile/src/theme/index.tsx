import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useColorScheme } from 'react-native';
import {
  BRAND_COVER,
  DEFAULT_APPEARANCE,
  normalizeAppearance,
  resolveTheme,
  scaledFontSize,
  type Appearance,
  type BrandCoverTokens,
  type ResolvedTheme,
  type ThemeScheme,
  type ThemeTokens,
} from '@yai/shared';

/**
 * v1.1 主题系统（设备级，仅本机）：
 * - 语义 token + 4 主题色 + 3 档字号 × 系统无障碍缩放；
 * - 首帧前读取外观，避免主题闪烁；
 * - 启动页固定品牌深色封面（brandCover），不随明暗 / 主题色变化；
 * - 切换外观不重置会话 / 模型 / 登录态。
 */

const APPEARANCE_KEY = 'yai.mobile.appearance.v1';

export async function loadStoredAppearance(): Promise<Appearance> {
  try {
    const raw = await AsyncStorage.getItem(APPEARANCE_KEY);
    if (!raw) return DEFAULT_APPEARANCE;
    return normalizeAppearance(JSON.parse(raw));
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export async function saveStoredAppearance(appearance: Appearance): Promise<void> {
  await AsyncStorage.setItem(APPEARANCE_KEY, JSON.stringify(normalizeAppearance(appearance)));
}

export async function clearStoredAppearance(): Promise<void> {
  await AsyncStorage.removeItem(APPEARANCE_KEY);
}

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
} as const;

export interface ThemeContextValue {
  appearance: Appearance;
  resolved: ResolvedTheme;
  tokens: ThemeTokens;
  brandCover: BrandCoverTokens;
  fontScale: number;
  /** 首帧前外观读取是否完成。 */
  ready: boolean;
  /** 应用字号系数（系统无障碍缩放由 Text allowFontScaling 叠加）。 */
  fs: (size: number) => number;
  setAppearance: (next: Appearance) => void;
  updateAppearance: (patch: Partial<Appearance>) => void;
  resetAppearance: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function normalizeScheme(value: string | null | undefined): ThemeScheme | null {
  if (value === 'dark') return 'dark';
  if (value === 'light') return 'light';
  return null;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const [appearance, setAppearanceState] = useState<Appearance>(DEFAULT_APPEARANCE);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadStoredAppearance().then((saved) => {
      if (cancelled) return;
      setAppearanceState(saved);
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const resolved = useMemo(
    () =>
      resolveTheme({
        mode: appearance.mode,
        accent: appearance.accent,
        font: appearance.font,
        systemScheme: normalizeScheme(systemScheme),
      }),
    [appearance, systemScheme],
  );

  const setAppearance = useCallback((next: Appearance) => {
    const normalized = normalizeAppearance(next);
    setAppearanceState(normalized);
    void saveStoredAppearance(normalized).catch(() => undefined);
  }, []);

  const updateAppearance = useCallback((patch: Partial<Appearance>) => {
    setAppearanceState((current) => {
      const next = normalizeAppearance({ ...current, ...patch });
      void saveStoredAppearance(next).catch(() => undefined);
      return next;
    });
  }, []);

  const resetAppearance = useCallback(() => {
    setAppearanceState(DEFAULT_APPEARANCE);
    void clearStoredAppearance().catch(() => undefined);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      appearance,
      resolved,
      tokens: resolved.tokens,
      brandCover: resolved.brandCover,
      fontScale: resolved.fontScale,
      ready,
      fs: (size: number) => scaledFontSize(size, resolved.fontScale),
      setAppearance,
      updateAppearance,
      resetAppearance,
    }),
    [appearance, resolved, ready, setAppearance, updateAppearance, resetAppearance],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme 必须在 ThemeProvider 内使用');
  return context;
}

/** 生成随主题 / 字号变化的 StyleSheet（factory 必须是模块级稳定函数）。 */
export function useThemedStyles<T>(factory: (tokens: ThemeTokens, fs: (size: number) => number) => T): T {
  const { tokens, fs } = useTheme();
  return useMemo(() => factory(tokens, fs), [tokens, fs, factory]);
}

/** 启动页固定品牌封面样式（不随明暗 / 主题色变化）。 */
export function useBrandCoverStyles<T>(
  factory: (cover: BrandCoverTokens, fs: (size: number) => number) => T,
): T {
  const { brandCover, fs } = useTheme();
  return useMemo(() => factory(brandCover, fs), [brandCover, fs, factory]);
}

export { BRAND_COVER, DEFAULT_APPEARANCE };
export type { Appearance, BrandCoverTokens, ResolvedTheme, ThemeTokens };
