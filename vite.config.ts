import { defineConfig } from 'vitest/config';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  // itch.io など任意のサブパス／iframe 配信で動くよう、アセットを相対パスで参照する
  base: './',
  define: {
    // タイトル画面に表示するバージョン
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    target: 'es2022',
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
