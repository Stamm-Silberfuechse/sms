// Web Push on this device: subscribe/unsubscribe and remember the subscription for the login.
import { ref } from 'vue'
import { supabase } from '@/plugins/supabase'
import { api } from '@/utils/api'

export const pushSupported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

function keyBytes (base64url: string) {
  const padded = (base64url + '='.repeat((4 - base64url.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(padded), c => c.codePointAt(0)!)
}

export function usePush () {
  const subscribed = ref(false)
  const permission = ref<NotificationPermission>(pushSupported ? Notification.permission : 'denied')

  async function current () {
    if (!pushSupported) {
      return null
    }
    const registration = await navigator.serviceWorker.getRegistration()
    return (await registration?.pushManager.getSubscription()) ?? null
  }

  async function refresh () {
    subscribed.value = !!(await current())
  }

  async function subscribe () {
    permission.value = await Notification.requestPermission()
    if (permission.value !== 'granted') {
      throw new Error('Benachrichtigungen sind für diese Seite blockiert. Du kannst sie in den Browser-Einstellungen erlauben.')
    }
    const { key } = await api<{ key: string | null }>('/push/key')
    if (!key) {
      throw new Error('Benachrichtigungen sind auf dem Server nicht eingerichtet.')
    }
    const registration = await navigator.serviceWorker.ready
    const sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) })
    const json = sub.toJSON()
    const { error } = await supabase.from('push_subscriptions').upsert({
      endpoint: sub.endpoint, p256dh: json.keys!.p256dh, auth: json.keys!.auth, user_agent: navigator.userAgent.slice(0, 200),
    }, { onConflict: 'endpoint' })
    if (error) {
      throw error
    }
    subscribed.value = true
  }

  async function unsubscribe () {
    const sub = await current()
    if (sub) {
      await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
      await sub.unsubscribe()
    }
    subscribed.value = false
  }

  return { subscribed, permission, refresh, subscribe, unsubscribe }
}
