import { execSync } from 'node:child_process'
import { fileURLToPath, URL } from 'node:url'
import Vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import Vuetify, { transformAssetUrls } from 'vite-plugin-vuetify'

// Runtime settings (Supabase URL and key, Authentik) are not baked into the build: the app reads
// /config.json at start, which the deployment writes (deploy/build-frontend.sh). In development,
// put a config.json into public/ (git-ignored).

// The version: <year>.<month>.<day>+<iteration of the day> (SMS_VERSION from the deploy script, else scripts/version.sh) + commit
// (SMS_COMMIT, else asked from git when it's there)
function git (args: string): string {
  try {
    return execSync(`git ${args}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return ''
  }
}
function script (): string {
  try {
    return execSync('sh scripts/version.sh', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return ''
  }
}
const [base = '0.0.0', build = ''] = (process.env.SMS_VERSION || script() || '0.0.0').split('+')
const version = {
  base,
  build,
  commit: process.env.SMS_COMMIT ?? git('rev-parse --short HEAD'),
}

export default defineConfig({
  define: { __SMS_VERSION__: JSON.stringify(version) },
  plugins: [
    Vue({ template: { transformAssetUrls } }),
    Vuetify({ autoImport: true }),
    // installable app + Web Push; the service worker is src/sw.ts
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectRegister: false,
      registerType: 'autoUpdate',
      injectManifest: {
        // only the app's code; fonts and icons are kept once loaded, index.html/config.json network first (src/sw.ts)
        globPatterns: ['**/*.{js,css}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
      manifest: {
        name: 'SMS – Mitgliederverwaltung',
        short_name: 'SMS',
        lang: 'de',
        start_url: '/',
        display: 'standalone',
        theme_color: '#8d1d23',
        background_color: '#e0e0e0',
        icons: [
          // one set with a safe margin for both uses: launchers that ignore "maskable" would otherwise cut the logo at the circle
          { src: '/logo_maskable_192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: '/logo_maskable_512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
    }),
  ],
  build: { target: 'es2023' },
  resolve: {
    alias: { '@': fileURLToPath(new URL('src', import.meta.url)) },
  },
  server: { port: 3000 },
})
