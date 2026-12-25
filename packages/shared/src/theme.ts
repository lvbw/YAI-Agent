import {
  FONT_SIZE_IDS,
  ACCENT_IDS,
  type AccentId,
  type FontSizeId,
  type ThemeMode,
} from './personalization';

/**
 * v1.1 主题系统共享契约（纯函数，无 React Native 依赖）。
 * - 语义 token：light / dark 两套基础色 + 4 主题色（只影响 accent.*，不改 status.*）；
 * - 3 档字号系数；system 模式跟随系统，取不到系统值时回退 light；
 * - brandCover：启动页固定品牌深色封面，不随明暗 / 主题色变化（DV-01）。
 */

export type ThemeScheme = 'light' | 'dark';

export interface ThemeTokens {
  scheme: ThemeScheme;
  bg: {
    canvas: string;
    surface: string;
    subtle: string;
    strong: string;
  };
  border: {
    default: string;
    subtle: string;
  };
  text: {
    primary: string;
    secondary: string;
    tertiary: string;
    disabled: string;
  };
  accent: {
    primary: string;
    strong: string;
    soft: string;
    /** 强调色背景上的文字颜色：浅色模式白字，深色模式深字。 */
    onAccent: string;
  };
  status: {
    success: string;
    successSoft: string;
    warning: string;
    warningSoft: string;
    danger: string;
    dangerSoft: string;
    info: string;
    infoSoft: string;
  };
  overlay: {
    backdrop: string;
  };
  code: {
    background: string;
    text: string;
    lang: string;
  };
}

/** 启动页固定品牌深色封面（DV-01：固定品牌深色封面，不随明暗 / 主题色变化）。 */
export interface BrandCoverTokens {
  background: string;
  surface: string;
  border: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  eyebrow: string;
  accent: string;
  onAccent: string;
  faint: string;
  orbAmber: string;
  orbGreen: string;
  orbBlue: string;
}

export const BRAND_COVER: BrandCoverTokens = {
  background: '#123B33',
  surface: '#1B4A40',
  border: '#2F6357',
  text: '#FFFFFF',
  textSecondary: '#C5DDD5',
  textMuted: '#A9CBC0',
  eyebrow: '#8FC4B6',
  accent: '#7DD3B0',
  onAccent: '#123B33',
  faint: '#5E8A7E',
  orbAmber: '#F0B45B',
  orbGreen: '#5FC08B',
  orbBlue: '#6DA8D6',
};

export const FONT_SCALES: Record<FontSizeId, number> = {
  small: 0.88,
  standard: 1,
  large: 1.12,
};

interface BasePalette {
  bg: ThemeTokens['bg'];
  border: ThemeTokens['border'];
  text: ThemeTokens['text'];
  status: ThemeTokens['status'];
  overlay: ThemeTokens['overlay'];
  code: ThemeTokens['code'];
  accentOnAccent: string;
}

const BASE_PALETTES: Record<ThemeScheme, BasePalette> = {
  light: {
    bg: {
      canvas: '#F6F2E8',
      surface: '#FFFDF8',
      subtle: '#F2EDE2',
      strong: '#E8E1D3',
    },
    border: {
      default: '#DED6C7',
      subtle: '#ECE6DA',
    },
    text: {
      primary: '#1B1A17',
      secondary: '#3F3B34',
      tertiary: '#7A7468',
      disabled: '#A39B8D',
    },
    status: {
      success: '#2E6B4F',
      successSoft: '#E7F2EB',
      warning: '#B97816',
      warningSoft: '#FAF0DE',
      danger: '#B43B2A',
      dangerSoft: '#FBEAE6',
      info: '#2B5F8A',
      infoSoft: '#E7F0F8',
    },
    overlay: { backdrop: 'rgba(27, 26, 23, 0.48)' },
    code: { background: '#1B1A17', text: '#F5F2EA', lang: '#A9A293' },
    accentOnAccent: '#FFFFFF',
  },
  dark: {
    bg: {
      canvas: '#12110F',
      surface: '#1E1C18',
      subtle: '#27241E',
      strong: '#322E26',
    },
    border: {
      default: '#353129',
      subtle: '#2B2720',
    },
    text: {
      primary: '#F5F2EA',
      secondary: '#D8D1C3',
      tertiary: '#A9A293',
      disabled: '#7E7769',
    },
    status: {
      success: '#8FC7A2',
      successSoft: '#1D3327',
      warning: '#E3A63B',
      warningSoft: '#3A2E1A',
      danger: '#F08A6C',
      dangerSoft: '#3A221E',
      info: '#9EC3E3',
      infoSoft: '#1E2C38',
    },
    overlay: { backdrop: 'rgba(0, 0, 0, 0.58)' },
    code: { background: '#0C0B0A', text: '#F5F2EA', lang: '#A9A293' },
    accentOnAccent: '#1B1A17',
  },
};

interface AccentPalette {
  primary: string;
  strong: string;
  soft: string;
}

export const ACCENT_PALETTES: Record<AccentId, Record<ThemeScheme, AccentPalette>> = {
  persimmon: {
    light: { primary: '#D94F2B', strong: '#A8381C', soft: '#FBEAE4' },
    dark: { primary: '#E86A48', strong: '#F28B6E', soft: '#3A241E' },
  },
  teal: {
    light: { primary: '#0D5C57', strong: '#08403C', soft: '#E3F0EF' },
    dark: { primary: '#7BC9C2', strong: '#A6DDD8', soft: '#1D3331' },
  },
  blue: {
    light: { primary: '#2B5F8A', strong: '#1E4466', soft: '#E6F0F8' },
    dark: { primary: '#9EC3E3', strong: '#C2DBF0', soft: '#1E2C38' },
  },
  amber: {
    light: { primary: '#B97816', strong: '#8A5A10', soft: '#FBF0DE' },
    dark: { primary: '#E3A63B', strong: '#F0C06E', soft: '#3A2E1A' },
  },
};

export function themeTokensFor(scheme: ThemeScheme, accent: AccentId): ThemeTokens {
  const base = BASE_PALETTES[scheme];
  const accentPalette = ACCENT_PALETTES[accent][scheme];
  return {
    scheme,
    bg: { ...base.bg },
    border: { ...base.border },
    text: { ...base.text },
    accent: {
      primary: accentPalette.primary,
      strong: accentPalette.strong,
      soft: accentPalette.soft,
      onAccent: base.accentOnAccent,
    },
    status: { ...base.status },
    overlay: { ...base.overlay },
    code: { ...base.code },
  };
}

export interface ResolveThemeInput {
  mode: ThemeMode;
  accent: AccentId;
  font: FontSizeId;
  /** 系统当前明暗；null / undefined（无媒体查询 / 取不到系统值）时回退 light。 */
  systemScheme?: ThemeScheme | null;
}

export interface ResolvedTheme {
  scheme: ThemeScheme;
  mode: ThemeMode;
  accent: AccentId;
  font: FontSizeId;
  fontScale: number;
  tokens: ThemeTokens;
  brandCover: BrandCoverTokens;
}

export function resolveScheme(mode: ThemeMode, systemScheme?: ThemeScheme | null): ThemeScheme {
  if (mode === 'light' || mode === 'dark') return mode;
  return systemScheme === 'dark' ? 'dark' : 'light';
}

export function resolveTheme(input: ResolveThemeInput): ResolvedTheme {
  const scheme = resolveScheme(input.mode, input.systemScheme);
  return {
    scheme,
    mode: input.mode,
    accent: input.accent,
    font: input.font,
    fontScale: FONT_SCALES[input.font],
    tokens: themeTokensFor(scheme, input.accent),
    brandCover: BRAND_COVER,
  };
}

/** 应用字号系数（系统无障碍缩放由 React Native Text allowFontScaling 叠加）。 */
export function scaledFontSize(baseSize: number, fontScale: number): number {
  return Math.round(baseSize * fontScale * 100) / 100;
}

// ---------------------------------------------------------------------------
// 对比度辅助（供视觉回归测试与评审使用）
// ---------------------------------------------------------------------------

function channelLuminance(channel: number): number {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const normalized = hex.trim().replace(/^#/, '');
  const full =
    normalized.length === 3
      ? normalized
          .split('')
          .map((part) => `${part}${part}`)
          .join('')
      : normalized;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

export function contrastRatio(foreground: string, background: string): number {
  const left = relativeLuminance(foreground);
  const right = relativeLuminance(background);
  const lighter = Math.max(left, right);
  const darker = Math.min(left, right);
  return (lighter + 0.05) / (darker + 0.05);
}

/** 生成 3 明暗 × 4 主题色 × 3 字号的完整组合（用于 3×4×3 视觉回归）。 */
export function buildThemeMatrix(systemScheme?: ThemeScheme | null): ResolvedTheme[] {
  const matrix: ResolvedTheme[] = [];
  for (const mode of ['system', 'light', 'dark'] as const) {
    for (const accent of ACCENT_IDS) {
      for (const font of FONT_SIZE_IDS) {
        matrix.push(resolveTheme({ mode, accent, font, systemScheme }));
      }
    }
  }
  return matrix;
}
