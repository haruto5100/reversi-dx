import { defineConfig } from 'vitest/config';

export default defineConfig({
  // itch.io など任意のサブパス／iframe 配信で動くよう、アセットを相対パスで参照する
  base: './',
  build: {
    target: 'es2022',
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
