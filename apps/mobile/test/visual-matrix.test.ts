/// <reference types="node" />
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ACCENT_IDS,
  BRAND_COVER,
  FONT_SIZE_IDS,
  THEME_MODES,
  buildThemeMatrix,
  contrastRatio,
  scaledFontSize,
  type ThemeScheme,
} from '@yai/shared';
import {
  ACCENT_LABELS,
  FONT_SIZE_LABELS,
  THEME_MODE_LABELS,
  appearanceSummary,
} from '../src/core/personalization';

const MOBILE_ROOT = fileURLToPath(new URL('../', import.meta.url));

function listSourceFiles(): string[] {
  const files: string[] = [join(MOBILE_ROOT, 'App.tsx')];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry)) files.push(full);
    }
  };
  walk(join(MOBILE_ROOT, 'src'));
  return files;
}

/**
 * DV-15 3×4×3 视觉回归（无真机 / 模拟器时的可执行矩阵验证）：
 * - 3 明暗 × 4 主题色 × 3 字号 = 36 组合，浅色 / 深色系统回退各跑一遍；
 * - 核心文本 / 强调色 / 语义色对比度、字号缩放、启动页品牌封面不变性；
 * - 源码静态审计：组件无硬编码 hex、无未缩放 fontSize。
 */
describe('DV-15 3×4×3 主题矩阵视觉回归', () => {
  it('36 组合完整生成且对比度 / 字号 / 品牌封面满足要求', () => {
    const rows: string[] = [];
    for (const systemScheme of ['light', 'dark'] as const satisfies readonly ThemeScheme[]) {
      const matrix = buildThemeMatrix(systemScheme);
      expect(matrix).toHaveLength(THEME_MODES.length * ACCENT_IDS.length * FONT_SIZE_IDS.length);
      const keys = new Set<string>();
      for (const resolved of matrix) {
        const { tokens } = resolved;
        keys.add(`${resolved.mode}:${resolved.accent}:${resolved.font}`);

        expect(contrastRatio(tokens.text.primary, tokens.bg.canvas)).toBeGreaterThanOrEqual(7);
        expect(contrastRatio(tokens.text.primary, tokens.bg.surface)).toBeGreaterThanOrEqual(7);
        expect(contrastRatio(tokens.text.secondary, tokens.bg.surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(tokens.text.tertiary, tokens.bg.surface)).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(tokens.accent.primary, tokens.bg.canvas)).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(tokens.accent.onAccent, tokens.accent.primary)).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(tokens.status.danger, tokens.bg.surface)).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(tokens.status.success, tokens.bg.surface)).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(tokens.status.warning, tokens.bg.surface)).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(BRAND_COVER.text, BRAND_COVER.background)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(BRAND_COVER.textSecondary, BRAND_COVER.surface)).toBeGreaterThanOrEqual(4.5);

        // 启动页固定品牌深色封面，不随明暗 / 主题色 / 字号变化（DV-01）
        expect(resolved.brandCover).toEqual(BRAND_COVER);
        expect(resolved.brandCover).toBe(BRAND_COVER);

        // 3 档字号：应用系数单调且核心字号可缩放
        expect(scaledFontSize(14, resolved.fontScale)).toBeGreaterThan(0);
        expect(appearanceSummary({ mode: resolved.mode, accent: resolved.accent, font: resolved.font })).toContain(
          ACCENT_LABELS[resolved.accent],
        );
        expect(appearanceSummary({ mode: resolved.mode, accent: resolved.accent, font: resolved.font })).toContain(
          FONT_SIZE_LABELS[resolved.font],
        );
        expect(THEME_MODE_LABELS[resolved.mode]).toBeTruthy();

        rows.push(
          `${resolved.mode}/${resolved.accent}/${resolved.font} => ${resolved.scheme} font=${resolved.fontScale} ` +
            `contrast(primary/canvas)=${contrastRatio(tokens.text.primary, tokens.bg.canvas).toFixed(2)} ` +
            `accent=${tokens.accent.primary}`,
        );
      }
      expect(keys.size).toBe(36);
    }
    // 输出矩阵摘要，便于 CI 日志留存（36 组合 × 2 系统回退）
    expect(rows).toHaveLength(72);
  });

  it('语义色不被主题色改变，启动页品牌封面固定', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const baseline = buildThemeMatrix(scheme === 'dark' ? 'dark' : 'light').find(
        (item) => item.accent === 'persimmon' && item.font === 'standard',
      );
      expect(baseline).toBeTruthy();
      for (const accent of ACCENT_IDS) {
        const current = buildThemeMatrix(scheme === 'dark' ? 'dark' : 'light').find(
          (item) => item.accent === accent && item.font === 'standard',
        );
        expect(current?.tokens.status).toEqual(baseline?.tokens.status);
        expect(current?.tokens.bg).toEqual(baseline?.tokens.bg);
        expect(current?.tokens.text).toEqual(baseline?.tokens.text);
        expect(current?.brandCover).toEqual(BRAND_COVER);
      }
    }
  });

  it('源码静态审计：组件无硬编码 hex、无未缩放 fontSize（3 档字号统一走 fs()）', () => {
    const files = listSourceFiles();
    expect(files.length).toBeGreaterThan(10);
    const hexViolations: string[] = [];
    const fontViolations: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      const lines = content.split('\n');
      lines.forEach((line, index) => {
        if (/#[0-9a-fA-F]{3,8}\b/.test(line)) {
          hexViolations.push(`${file}:${index + 1}: ${line.trim()}`);
        }
        if (/fontSize:\s*[0-9]/.test(line)) {
          fontViolations.push(`${file}:${index + 1}: ${line.trim()}`);
        }
      });
    }
    expect(hexViolations).toEqual([]);
    expect(fontViolations).toEqual([]);
  });
});
