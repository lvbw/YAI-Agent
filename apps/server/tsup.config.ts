import { defineConfig } from 'tsup';

export default defineConfig({
  // 同时编译迁移执行入口，供生产镜像在无 tsx / 源码的情况下运行迁移
  entry: {
    index: 'src/index.ts',
    'migrate-cli': 'src/db/migrate-cli.ts',
  },
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  clean: true,
  sourcemap: true,
  // 将 @yai/shared 的 TS 源码打进产物，生产运行不依赖 workspace 源码解析
  noExternal: ['@yai/shared'],
});
