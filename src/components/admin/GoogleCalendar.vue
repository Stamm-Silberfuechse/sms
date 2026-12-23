<template>
  <section class="pa-4 pa-sm-6" data-test="google-calendar">
    <div class="d-flex flex-wrap align-center ga-2 mb-2">
      <div class="text-title-medium">Google Kalender</div>
      <v-chip v-if="state.configured" color="success" size="small" variant="tonal">verbunden</v-chip>
    </div>

    <p class="text-body-medium text-medium-emphasis mb-4">
      Das SMS kopiert die Termine eines Kalenders in einen Google-Kalender, den du teilen kannst. Gepflegt wird nur hier: Was jemand
      direkt in Google ändert, überschreibt der nächste Abgleich (gleich nach jeder Änderung und alle 15 Minuten).
    </p>

    <template v-if="!state.configured">
      <ol class="text-body-medium mb-4 steps">
        <li>In der Google Cloud Console ein Projekt wählen, die <strong>Google Calendar API</strong> aktivieren und ein <strong>Dienstkonto</strong> anlegen.</li>
        <li>Beim Dienstkonto unter „Schlüssel“ einen neuen JSON-Schlüssel erstellen und hier hochladen.</li>
        <li>Jeden Google-Kalender mit der Adresse des Dienstkontos teilen: „Änderungen an Terminen vornehmen“.</li>
        <li>Unten beim SMS-Kalender die Kalender-ID eintragen (Google: Einstellungen des Kalenders → „Kalender integrieren“).</li>
      </ol>
    </template>

    <v-alert
      v-if="state.configured && !state.readable"
      class="mb-4"
      density="compact"
      type="error"
      variant="tonal"
    >Der gespeicherte Schlüssel lässt sich nicht lesen (SETTINGS_KEY geändert?). Bitte neu hochladen.</v-alert>

    <div v-if="state.configured" class="mb-4">
      <div class="text-body-small text-medium-emphasis">Dienstkonto – teile die Kalender mit dieser Adresse</div>

      <div class="d-flex align-center ga-1">
        <code class="text-body-medium" data-test="google-client-email">{{ state.client_email }}</code>

        <v-btn
          aria-label="Adresse kopieren"
          icon="mdi-content-copy"
          size="small"
          variant="text"
          @click="copy"
        />
      </div>
    </div>

    <div class="d-flex flex-wrap ga-2 mb-4">
      <v-btn
        color="primary"
        :disabled="!state.can_store"
        :loading="uploading"
        prepend-icon="mdi-key-outline"
        :variant="state.configured ? 'tonal' : 'flat'"
        @click="pick?.click()"
      >{{ state.configured ? 'Anderen Schlüssel hochladen' : 'Schlüssel (JSON) hochladen' }}</v-btn>

      <v-btn
        v-if="state.configured"
        data-test="google-sync"
        :disabled="linked.length === 0"
        :loading="syncing"
        prepend-icon="mdi-sync"
        variant="tonal"
        @click="syncNow"
      >Jetzt abgleichen</v-btn>

      <v-btn v-if="state.configured" prepend-icon="mdi-link-off" variant="text" @click="disconnect">Trennen</v-btn>

      <input
        ref="pick"
        accept="application/json,.json"
        class="d-none"
        data-test="google-key-input"
        type="file"
        @change="upload"
      >
    </div>

    <v-alert
      v-if="!state.can_store"
      class="mb-4"
      density="compact"
      type="warning"
      variant="tonal"
    >Auf dem Server fehlt SETTINGS_KEY: Der Schlüssel kann nicht gespeichert werden.</v-alert>

    <v-table v-if="state.configured && linked.length > 0" density="compact">
      <thead>
        <tr>
          <th>Kalender</th>
          <th>Termine</th>
          <th>Zuletzt abgeglichen</th>
        </tr>
      </thead>

      <tbody>
        <tr v-for="c in linked" :key="c.id" data-test="google-calendar-row">
          <td>
            {{ c.name }}
            <div class="text-body-small text-medium-emphasis">{{ c.google_calendar_id }}{{ c.google_details ? '' : ' · nur Titel und Zeit' }}</div>
          </td>

          <td>{{ c.events }}</td>

          <td>
            <span v-if="c.error" class="text-error">{{ c.error }}</span>
            <span v-else>{{ c.synced_at ? formatDateTime(c.synced_at) : 'noch nicht' }}</span>
          </td>
        </tr>
      </tbody>
    </v-table>

    <p v-else-if="state.configured" class="text-body-medium text-medium-emphasis">
      Noch kein Kalender verknüpft: Trage unten beim Kalender die Google-Kalender-ID ein.
    </p>
  </section>

  <v-divider />
</template>

<script lang="ts" setup>
  // Google Calendar (#8): the service account's key (stored encrypted by sms-api, never shown again), its address to share the calendars
  // with, and per linked calendar the last run. The link itself (Google calendar id) is set in the calendar's dialog.
  import { computed, onMounted, reactive, ref } from 'vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'
  import { formatDateTime } from '@/utils/format'

  interface Linked { id: string, name: string, google_calendar_id: string | null, google_details: boolean, synced_at: string | null, events: number, error: string }
  interface State { configured: boolean, client_email: string, readable: boolean, can_store: boolean, calendars: Linked[] }

  const session = useSessionStore()
  const notify = useNotify()
  const state = reactive<State>({ configured: false, client_email: '', readable: true, can_store: true, calendars: [] })
  const linked = computed(() => state.calendars.filter(c => c.google_calendar_id))
  const pick = ref<HTMLInputElement>()
  const uploading = ref(false)
  const syncing = ref(false)
  const org = () => session.org!.id

  const fail = (error: unknown) => notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')

  async function load () {
    try {
      Object.assign(state, await api<State>(`/admin/google-calendar?org=${org()}`))
    } catch (error) {
      fail(error)
    }
  }
  onMounted(load)
  defineExpose({ load })

  async function upload (e: Event) {
    const input = e.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) {
      return
    }
    uploading.value = true
    try {
      Object.assign(state, await api<State>('/admin/google-calendar', { method: 'PUT', body: JSON.stringify({ org: org(), key: await file.text() }) }))
      notify.success('Schlüssel gespeichert')
    } catch (error) {
      fail(error)
    } finally {
      uploading.value = false
    }
  }

  async function syncNow () {
    syncing.value = true
    try {
      const r = await api<State & { done: number, errors: number }>('/admin/google-calendar/sync', { method: 'POST', body: JSON.stringify({ org: org() }) })
      Object.assign(state, r)
      if (r.errors > 0) {
        notify.error('Nicht alles ließ sich abgleichen, siehe Tabelle.')
      } else {
        notify.success(r.done > 0 ? `${r.done} Änderungen übertragen` : 'Alles ist auf dem neuesten Stand')
      }
    } catch (error) {
      fail(error)
    } finally {
      syncing.value = false
    }
  }

  async function disconnect () {
    if (!(await confirm({ title: 'Google Kalender trennen', text: 'Die Termine bleiben in Google stehen, werden aber nicht mehr aktualisiert. Der Schlüssel wird gelöscht.', action: 'Trennen' }))) {
      return
    }
    try {
      Object.assign(state, await api<State>(`/admin/google-calendar?org=${org()}`, { method: 'DELETE' }))
    } catch (error) {
      fail(error)
    }
  }

  async function copy () {
    await navigator.clipboard?.writeText(state.client_email).catch(() => {})
    notify.success('Adresse kopiert')
  }
</script>

<style scoped>
.steps {
  padding-inline-start: 1.25rem;
}

.steps li + li {
  margin-top: 4px;
}
</style>
