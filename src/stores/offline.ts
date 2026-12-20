// Fahrtenmappen on this device (#284). The list entries (event, dates, how many persons) are readable; the content is only
// with the passkey. Unlocked content lives in memory only and is locked again after 5 minutes in the background, by "Sperren"
// and at logout (which deletes everything offline). Bundles past their window are deleted at every start; when online, the
// server says which still count (revoked in Mein Konto, no longer leading the event), the others are deleted too.
// Changes made in a bundle (attendance, incidents, #285) go into an outbox, encrypted with the passkey like the bundle, and are
// sent while there is a connection and the passkey is unlocked; an entry is removed only after the server took it.
import type { OfflineBundleData, OfflineBundleRecord, OfflineIncident, OfflineParticipant, OfflinePasskey, OutboxMeta, OutboxPayload, OutboxRecord } from '@/types/offline'
import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import { online } from '@/composables/connection'
import { lastAccountId } from '@/plugins/auth'
import { describeError, supabase } from '@/plugins/supabase'
import { api, ApiError } from '@/utils/api'
import { isNetworkError } from '@/utils/offline'
import { decryptJson, deriveKey, encryptJson } from '@/utils/offlineCrypto'
import * as idb from '@/utils/offlineDb'
import { participantKey, refOf } from '@/utils/offlineView'
import { createPasskey, deviceName, PasskeyError, passkeySecret } from '@/utils/passkey'

export const AUTO_LOCK_MS = 5 * 60_000

let secret: ArrayBuffer | null = null
let lockTimer: ReturnType<typeof setTimeout> | null = null

export const useOfflineStore = defineStore('offline', () => {
  const accountId = ref<string | null>(null)
  const records = ref<OfflineBundleRecord[]>([])
  const opened = shallowRef(new Map<string, OfflineBundleData>())
  const unlocked = ref(false)
  const loaded = ref(false)

  const list = computed(() => records.value.toSorted((a, b) => a.startsAt.localeCompare(b.startsAt)))

  /** the bundles of the login (default: the last one on this device); past ones are deleted */
  async function load (account?: string | null) {
    const id = account ?? await lastAccountId().catch(() => null)
    if (id !== accountId.value) {
      lock()
    }
    accountId.value = id
    if (!id) {
      records.value = []
      loaded.value = true
      return
    }
    const now = Date.now()
    const all = await idb.getAll<OfflineBundleRecord>('bundles').catch(() => [])
    for (const r of all.filter(r => Date.parse(r.validUntil) <= now)) {
      await idb.remove('bundles', r.id)
    }
    records.value = all.filter(r => r.accountId === id && Date.parse(r.validUntil) > now)
    await loadOutbox()
    loaded.value = true
  }

  function byEvent (eventId: string) {
    return records.value.find(r => r.eventId === eventId) ?? null
  }

  async function passkeyOf (id: string) {
    return idb.get<OfflinePasskey>('passkeys', id)
  }

  async function openAll () {
    const map = new Map<string, OfflineBundleData>()
    for (const r of records.value) {
      try {
        const key = await deriveKey(secret!, r.id, 'bundle')
        map.set(r.id, await decryptJson<OfflineBundleData>(key, r, r.id))
      } catch {
        // another passkey (e.g. made anew): this bundle can't be opened any more and is shown as such
      }
    }
    opened.value = map
  }

  /** asks for the passkey and opens all bundles of the login */
  async function unlock () {
    const passkey = accountId.value ? await passkeyOf(accountId.value) : undefined
    if (!passkey) {
      throw new PasskeyError('Auf diesem Gerät gibt es keinen Passkey für die Fahrtenmappe.')
    }
    secret = await passkeySecret(passkey.credentialId)
    await openAll()
    await openOutbox()
    unlocked.value = true
    void flush()
  }

  function lock () {
    secret = null
    opened.value = new Map()
    pendingRefs.value = new Set()
    unlocked.value = false
  }

  /** downloads the event's bundle and stores it encrypted (makes the passkey the first time); replaces an older one */
  async function save (eventId: string, account: string, username: string): Promise<OfflineBundleRecord> {
    let passkey = await passkeyOf(account)
    let key: ArrayBuffer | null = account === accountId.value ? secret : null
    if (!passkey) {
      const made = await createPasskey(username)
      passkey = { accountId: account, credentialId: made.credentialId, createdAt: new Date().toISOString() }
      await idb.put('passkeys', passkey)
      key = made.secret
    }
    key ??= await passkeySecret(passkey.credentialId)
    const data = await api<OfflineBundleData>(`/offline/events/${eventId}/bundle`, { method: 'POST', body: JSON.stringify({ device: deviceName() }) })
    const sealed = await encryptJson(await deriveKey(key, data.id, 'bundle'), data, data.id)
    const record: OfflineBundleRecord = {
      id: data.id,
      accountId: account,
      organizationId: data.organization_id,
      eventId,
      title: data.event.title,
      startsAt: data.event.starts_at,
      endsAt: data.event.ends_at,
      allDay: data.event.all_day,
      validFrom: data.valid_from,
      validUntil: data.valid_until,
      createdAt: data.created_at,
      persons: data.participants.length,
      ...sealed,
    }
    await idb.put('bundles', record)
    if (accountId.value !== account) {
      await load(account)
    }
    const old = records.value.filter(r => r.eventId === eventId && r.id !== record.id)
    for (const r of old) {
      await remove(r.id)
    }
    records.value = [...records.value.filter(r => r.id !== record.id), record]
    // the passkey just confirmed: everything of the login is open now
    secret = key
    await openAll()
    unlocked.value = true
    // keep the data even when the browser runs short of space (installed apps get this anyway)
    await navigator.storage?.persist?.().catch(() => false)
    return record
  }

  /** deletes a bundle from the device; with a connection the server notes it as revoked */
  async function remove (id: string, { revoke = true } = {}) {
    await idb.remove('bundles', id)
    records.value = records.value.filter(r => r.id !== id)
    const map = new Map(opened.value)
    map.delete(id)
    opened.value = map
    if (revoke && online.value) {
      await supabase.from('offline_bundles').update({ revoked_at: new Date().toISOString() }).eq('id', id).then(() => undefined, () => undefined)
    }
  }

  /** with a connection: deletes the bundles the server no longer counts (revoked, not leading the event any more) */
  async function sync () {
    if (!online.value || records.value.length === 0) {
      return
    }
    const ids = records.value.map(r => r.id)
    const { data, error } = await supabase.rpc('offline_bundles_valid', { ids })
    if (error || !Array.isArray(data)) {
      return
    }
    const valid = new Set(data as string[])
    for (const id of ids.filter(id => !valid.has(id))) {
      await remove(id, { revoke: false })
    }
  }

  // ---- outbox (#285): changes made in a bundle, encrypted with the passkey, sent once there is a connection ----

  const outbox = ref<OutboxMeta[]>([])
  const flushing = ref(false)
  /** ids of incidents and participants with changes not sent yet (known while unlocked) */
  const pendingRefs = ref(new Set<string>())

  async function loadOutbox () {
    const all = await idb.getAll<OutboxRecord>('outbox').catch(() => [])
    outbox.value = all.filter(o => o.accountId === accountId.value).map(({ iv: _iv, data: _data, ...meta }) => meta).toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))
  }

  async function openOutbox (): Promise<Array<{ record: OutboxRecord, payload: OutboxPayload }>> {
    const all = (await idb.getAll<OutboxRecord>('outbox')).filter(o => o.accountId === accountId.value)
    const out = []
    for (const record of all.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      try {
        out.push({ record, payload: await decryptJson<OutboxPayload>(await deriveKey(secret!, record.bundleId, 'outbox'), record, record.bundleId) })
      } catch {
        // another passkey: can't be sent any more
      }
    }
    pendingRefs.value = new Set(out.map(o => refOf(o.payload)))
    return out
  }

  /** changes the opened bundle and stores it again (encrypted) */
  async function updateBundle (id: string, change: (data: OfflineBundleData) => void) {
    const record = records.value.find(r => r.id === id)
    const current = opened.value.get(id)
    if (!record || !current || !secret) {
      throw new PasskeyError('Die Fahrtenmappe ist gesperrt.')
    }
    const data = structuredClone(current)
    change(data)
    const sealed = await encryptJson(await deriveKey(secret, id, 'bundle'), data, id)
    const next = { ...record, ...sealed }
    await idb.put('bundles', next)
    records.value = records.value.map(r => (r.id === id ? next : r))
    opened.value = new Map(opened.value).set(id, data)
  }

  async function enqueue (bundleId: string, payload: OutboxPayload) {
    const record = records.value.find(r => r.id === bundleId)
    if (!record || !secret || !accountId.value) {
      throw new PasskeyError('Die Fahrtenmappe ist gesperrt.')
    }
    const sealed = await encryptJson(await deriveKey(secret, bundleId, 'outbox'), payload, bundleId)
    const entry: OutboxRecord = {
      id: crypto.randomUUID(), accountId: accountId.value, bundleId, eventId: record.eventId, organizationId: record.organizationId,
      createdAt: new Date().toISOString(), error: null, ...sealed,
    }
    await idb.put('outbox', entry)
    pendingRefs.value = new Set(pendingRefs.value).add(refOf(payload))
    await loadOutbox()
    void flush()
  }

  /** ticks a participant as there or not, in the bundle and for the server */
  async function setAttendance (bundleId: string, participant: OfflineParticipant, attended: boolean) {
    const key = participantKey(participant)
    await updateBundle(bundleId, data => {
      const p = data.participants.find(x => participantKey(x) === key)
      if (p) {
        p.attended = attended
      }
    })
    await enqueue(bundleId, {
      kind: 'attendance', person_id: participant.person_id, registration_id: participant.registration?.id ?? null,
      attended, at: new Date().toISOString(),
    })
  }

  /** notes an incident in the bundle and for the server */
  async function addIncident (bundleId: string, input: { participant: OfflineParticipant | null, name: string, occurredAt: string, text: string }) {
    const incident: OfflineIncident = {
      id: crypto.randomUUID(),
      person_id: input.participant?.person_id ?? null,
      registration_id: input.participant?.registration?.id ?? null,
      person_name: input.participant ? `${input.participant.first_name} ${input.participant.last_name}` : input.name,
      occurred_at: input.occurredAt,
      text: input.text,
    }
    await updateBundle(bundleId, data => {
      data.incidents = [...(data.incidents ?? []), incident]
    })
    await enqueue(bundleId, { kind: 'incident', ...incident })
  }

  async function send (record: OutboxRecord, payload: OutboxPayload) {
    if (payload.kind === 'incident') {
      await api(`/offline/events/${record.eventId}/incidents`, { method: 'POST', body: JSON.stringify(payload) })
      return
    }
    let result
    if (payload.registration_id) {
      result = await supabase.from('event_registrations').update({ attended: payload.attended }).eq('id', payload.registration_id).select('id')
    } else if (payload.attended) {
      result = await supabase.from('event_attendance')
        .upsert({ organization_id: record.organizationId, event_id: record.eventId, person_id: payload.person_id, attended: true })
        .select('person_id')
    } else {
      result = await supabase.from('event_attendance').delete().eq('event_id', record.eventId).eq('person_id', payload.person_id!).select('person_id')
    }
    if (result.error) {
      throw result.error
    }
    // RLS lets an update pass without changing anything: no row means no right (any more)
    if (payload.registration_id && (result.data ?? []).length === 0) {
      throw new Error('Die Anmeldung gibt es nicht mehr oder dir fehlt die Berechtigung.')
    }
  }

  /** sends what waits (needs a connection and the unlocked passkey); attendance: only the last change per person */
  async function flush () {
    if (!online.value || !secret || flushing.value) {
      return
    }
    flushing.value = true
    try {
      const entries = await openOutbox()
      const last = new Map<string, string>()
      for (const { record, payload } of entries) {
        if (payload.kind === 'attendance') {
          last.set(`${record.eventId}:${refOf(payload)}`, record.id)
        }
      }
      for (const { record, payload } of entries) {
        if (payload.kind === 'attendance' && last.get(`${record.eventId}:${refOf(payload)}`) !== record.id) {
          await idb.remove('outbox', record.id)
          continue
        }
        try {
          await send(record, payload)
          await idb.remove('outbox', record.id)
        } catch (error) {
          if (isNetworkError(error) || (error instanceof ApiError && error.status === 0)) {
            break
          }
          await idb.put('outbox', { ...record, error: describeError(error as { message?: string, code?: string }) || String(error) })
        }
      }
      await openOutbox()
    } finally {
      flushing.value = false
      await loadOutbox()
    }
  }

  async function discard (id: string) {
    await idb.remove('outbox', id)
    await loadOutbox()
    if (secret) {
      await openOutbox()
    }
  }

  // the connection is back: send what waits (if unlocked)
  watch(online, value => {
    if (value) {
      void flush()
    }
  })

  return {
    accountId, records, list, opened, unlocked, loaded, outbox, flushing, pendingRefs,
    load, byEvent, unlock, lock, save, remove, sync, setAttendance, addIncident, flush, discard,
  }
})

/** locks the unlocked bundles after some time in the background (once, at start) */
export function watchOfflineLock (store: ReturnType<typeof useOfflineStore>) {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      lockTimer ??= setTimeout(() => {
        lockTimer = null
        store.lock()
      }, AUTO_LOCK_MS)
    } else if (lockTimer) {
      clearTimeout(lockTimer)
      lockTimer = null
    }
  })
}
