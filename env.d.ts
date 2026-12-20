/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

/** the app's version, set at build time (vite.config.mts) */
declare const __SMS_VERSION__: { base: string, build: string, commit: string }
