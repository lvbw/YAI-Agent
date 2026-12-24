import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  clean: true,
  sourcemap: true,
  // 将 @yai/shared 的 TS 源码打进产物，生产运行不依赖 workspace 源码解析
  noExternal: ['@yai/shared'],
});
