import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

// unit tests of plain TypeScript modules (src/**/*.test.ts); pages are covered by the browser tests in e2e/
export default defineConfig({
  define: { __SMS_VERSION__: JSON.stringify({ base: '0.0', build: '', commit: '' }) },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
  resolve: { alias: { '@': fileURLToPath(new URL('src', import.meta.url)) } },
})
