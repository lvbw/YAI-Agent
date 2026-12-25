import { describe, expect, it } from 'vitest';
import {
  ACCENT_IDS,
  BRAND_COVER,
  FONT_SCALES,
  FONT_SIZE_IDS,
  THEME_MODES,
  buildThemeMatrix,
  contrastRatio,
  resolveScheme,
  resolveTheme,
  scaledFontSize,
  themeTokensFor,
} from '../src';

describe('主题语义 token', () => {
  it('light / dark 基础色值与 ADR-0002 一致', () => {
    const light = themeTokensFor('light', 'persimmon');
    const dark = themeTokensFor('dark', 'persimmon');
    expect(light.bg.canvas).toBe('#F6F2E8');
    expect(light.bg.surface).toBe('#FFFDF8');
    expect(light.bg.subtle).toBe('#F2EDE2');
    expect(light.bg.strong).toBe('#E8E1D3');
    expect(light.border.default).toBe('#DED6C7');
    expect(light.text.primary).toBe('#1B1A17');
    expect(light.text.tertiary).toBe('#7A7468');
    expect(light.status.success).toBe('#2E6B4F');
    expect(light.status.warning).toBe('#B97816');
    expect(light.status.danger).toBe('#B43B2A');
    expect(light.status.info).toBe('#2B5F8A');
    expect(dark.bg.canvas).toBe('#12110F');
    expect(dark.bg.surface).toBe('#1E1C18');
    expect(dark.text.primary).toBe('#F5F2EA');
    expect(dark.status.success).toBe('#8FC7A2');
    expect(dark.status.danger).toBe('#F08A6C');
  });

  it('4 个主题色（默认朱砂）：浅色 / 深色 accent 值正确', () => {
    expect(themeTokensFor('light', 'persimmon').accent.primary).toBe('#D94F2B');
    expect(themeTokensFor('dark', 'persimmon').accent.primary).toBe('#E86A48');
    expect(themeTokensFor('light', 'teal').accent.primary).toBe('#0D5C57');
    expect(themeTokensFor('dark', 'teal').accent.primary).toBe('#7BC9C2');
    expect(themeTokensFor('light', 'blue').accent.primary).toBe('#2B5F8A');
    expect(themeTokensFor('dark', 'blue').accent.primary).toBe('#9EC3E3');
    expect(themeTokensFor('light', 'amber').accent.primary).toBe('#B97816');
    expect(themeTokensFor('dark', 'amber').accent.primary).toBe('#E3A63B');
  });

  it('主题色只改 accent.*，不改 status.danger / success', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const baseline = themeTokensFor(scheme, 'persimmon');
      for (const accent of ACCENT_IDS) {
        const current = themeTokensFor(scheme, accent);
        expect(current.status).toEqual(baseline.status);
        expect(current.bg).toEqual(baseline.bg);
        expect(current.text).toEqual(baseline.text);
      }
    }
  });

  it('system 模式跟随系统，取不到系统值回退 light；显式模式覆盖系统', () => {
    expect(resolveScheme('system', 'dark')).toBe('dark');
    expect(resolveScheme('system', 'light')).toBe('light');
    expect(resolveScheme('system', null)).toBe('light');
    expect(resolveScheme('system', undefined)).toBe('light');
    expect(resolveScheme('light', 'dark')).toBe('light');
    expect(resolveScheme('dark', 'light')).toBe('dark');
  });

  it('3 档字号系数 0.88 / 1.0 / 1.12 与应用缩放', () => {
    expect(FONT_SCALES).toEqual({ small: 0.88, standard: 1, large: 1.12 });
    expect(scaledFontSize(14, FONT_SCALES.standard)).toBe(14);
    expect(scaledFontSize(14, FONT_SCALES.large)).toBeCloseTo(15.68);
    expect(scaledFontSize(14, FONT_SCALES.small)).toBeCloseTo(12.32);
  });
});

describe('启动页品牌封面（DV-01）', () => {
  it('固定品牌深色封面，不随明暗 / 主题色 / 字号变化', () => {
    const matrix = buildThemeMatrix('dark');
    expect(matrix).toHaveLength(36);
    for (const resolved of matrix) {
      expect(resolved.brandCover).toEqual(BRAND_COVER);
      expect(resolved.brandCover).toBe(BRAND_COVER);
    }
    expect(BRAND_COVER.background).toBe('#123B33');
    expect(contrastRatio(BRAND_COVER.text, BRAND_COVER.background)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('3 模式 × 4 主题色 × 3 字号视觉回归矩阵', () => {
  it('36 组合完整生成，核心文本与强调色满足对比度要求', () => {
    for (const systemScheme of ['light', 'dark', null] as const) {
      const matrix = buildThemeMatrix(systemScheme);
      expect(matrix).toHaveLength(THEME_MODES.length * ACCENT_IDS.length * FONT_SIZE_IDS.length);
      for (const resolved of matrix) {
        const { tokens } = resolved;
        expect(contrastRatio(tokens.text.primary, tokens.bg.canvas)).toBeGreaterThanOrEqual(7);
        expect(contrastRatio(tokens.text.primary, tokens.bg.surface)).toBeGreaterThanOrEqual(7);
        expect(contrastRatio(tokens.text.secondary, tokens.bg.surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(tokens.accent.primary, tokens.bg.canvas)).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(tokens.accent.onAccent, tokens.accent.primary)).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(tokens.status.danger, tokens.bg.surface)).toBeGreaterThanOrEqual(3);
        expect(resolved.fontScale).toBe(FONT_SCALES[resolved.font]);
        expect(resolved.brandCover).toBe(BRAND_COVER);
      }
    }
  });

  it('resolveTheme 保留 mode / accent / font 并返回 scheme 与 tokens', () => {
    const resolved = resolveTheme({ mode: 'system', accent: 'teal', font: 'large', systemScheme: 'dark' });
    expect(resolved.scheme).toBe('dark');
    expect(resolved.mode).toBe('system');
    expect(resolved.accent).toBe('teal');
    expect(resolved.font).toBe('large');
    expect(resolved.tokens.accent.primary).toBe('#7BC9C2');
    expect(resolved.tokens.bg.canvas).toBe('#12110F');
  });
});
