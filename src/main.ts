import { createPinia } from 'pinia'
import { registerSW } from 'virtual:pwa-register'
import { createApp } from 'vue'
import { watchConnection } from '@/composables/connection'
import { loadConfig } from '@/config'
import { initAuth } from '@/plugins/auth'
import { initSupabase } from '@/plugins/supabase'
import vuetify from '@/plugins/vuetify'
import router from '@/router'
import { useOfflineStore, watchOfflineLock } from '@/stores/offline'
import App from './App.vue'
// fonts are self-hosted (no requests to Google; works offline): Roboto for text, Quicksand for
// headings, Borel only for the app bar title
import '@fontsource/roboto/300.css'
import '@fontsource/roboto/400.css'
import '@fontsource/roboto/500.css'
import '@fontsource/roboto/700.css'
import '@fontsource/quicksand/600.css'
import '@fontsource/quicksand/700.css'
import '@fontsource/borel/400.css'
import '@/styles/main.css'

async function start () {
  watchConnection()
  try {
    const config = await loadConfig()
    initAuth(config)
    initSupabase(config)
    document.title = config.title
  } catch (error) {
    console.error(error)
    document.body.textContent = 'Die App ist nicht richtig eingerichtet (config.json fehlt oder ist fehlerhaft).'
    return
  }
  const pinia = createPinia()
  createApp(App).use(vuetify).use(pinia).use(router).mount('#app')
  // unlocked Fahrtenmappen lock again after a while in the background (#284)
  watchOfflineLock(useOfflineStore(pinia))
  // service worker: installable app and push notifications (not in development)
  if (import.meta.env.PROD) {
    registerSW({ immediate: true })
  }
}

start()
