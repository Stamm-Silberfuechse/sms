// The notification center of the signed-in login (#273): the newest entries, the unread count, live updates through Realtime
// (another device marking something as read counts too). sms-api writes the entries; here they are only read, marked and deleted.
import type { AppNotification } from '@/types/db'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { supabase } from '@/plugins/supabase'

const PAGE = 30

export const useNotificationStore = defineStore('notifications', () => {
  const items = ref<AppNotification[]>([])
  const unread = ref(0)
  const loaded = ref(false)
  const more = ref(false)
  let account = ''
  let channel: ReturnType<typeof supabase.channel> | null = null

  const latest = computed(() => items.value.slice(0, 3))

  async function countUnread () {
    const { count } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null)
    unread.value = count ?? 0
  }

  /** the first page again (keeps as many as were shown, so "Mehr laden" isn't undone by a live update) */
  async function reload () {
    const size = Math.max(PAGE, items.value.length)
    const { data } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(size + 1)
    const rows = (data ?? []) as AppNotification[]
    more.value = rows.length > size
    items.value = rows.slice(0, size)
    loaded.value = true
    await countUnread()
  }

  async function loadMore () {
    const last = items.value.at(-1)
    if (!last) {
      return
    }
    const { data } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).lt('created_at', last.created_at).limit(PAGE + 1)
    const rows = (data ?? []) as AppNotification[]
    more.value = rows.length > PAGE
    items.value = [...items.value, ...rows.slice(0, PAGE)]
  }

  /** starts (or switches) for a login; an empty id stops */
  async function start (accountId: string) {
    if (accountId === account) {
      return
    }
    stop()
    account = accountId
    if (!accountId) {
      return
    }
    channel = supabase.channel(`notifications-${accountId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `account_id=eq.${accountId}` }, () => {
        void reload()
      })
      .subscribe()
    await reload()
  }

  function stop () {
    void channel?.unsubscribe()
    channel = null
    account = ''
    items.value = []
    unread.value = 0
    loaded.value = false
  }

  async function markRead (id: string) {
    const item = items.value.find(n => n.id === id)
    if (item?.read_at) {
      return
    }
    const now = new Date().toISOString()
    if (item) {
      item.read_at = now
      unread.value = Math.max(0, unread.value - 1)
    }
    await supabase.from('notifications').update({ read_at: now }).eq('id', id).is('read_at', null)
    if (!item) {
      await countUnread()
    }
  }

  async function markAllRead () {
    const now = new Date().toISOString()
    for (const n of items.value) {
      n.read_at ??= now
    }
    unread.value = 0
    await supabase.from('notifications').update({ read_at: now }).is('read_at', null)
  }

  async function remove (id: string) {
    const item = items.value.find(n => n.id === id)
    items.value = items.value.filter(n => n.id !== id)
    if (item && !item.read_at) {
      unread.value = Math.max(0, unread.value - 1)
    }
    await supabase.from('notifications').delete().eq('id', id)
  }

  return { items, latest, unread, loaded, more, start, stop, reload, loadMore, markRead, markAllRead, remove }
})
