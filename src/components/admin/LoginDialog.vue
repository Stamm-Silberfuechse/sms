<template>
  <FormDialog
    v-model="open"
    :max-width="640"
    readonly
    :subtitle="login.email"
    :title="login.name || login.email"
    @open="reset"
  >
    <template #activator="{ props: activator }">
      <slot name="activator" :props="activator" />
    </template>

    <div class="form-grid">
      <p class="full text-body-medium text-medium-emphasis">
        Name und E-Mail-Adresse ändert die Person selbst unter „Mein Konto“, das Passwort über „Passwort vergessen“ auf der Anmeldeseite.
      </p>

      <div class="full">
        <div class="form-section-title">Sicherheit</div>

        <p class="text-body-medium text-medium-emphasis mb-3">
          <template v-if="security">
            {{ security.sessions }} {{ security.sessions === 1 ? 'angemeldetes Gerät' : 'angemeldete Geräte' }},
            {{ security.devices.length === 0 ? 'kein zweiter Faktor' : security.devices.map(d => d.type || d.name).join(', ') }}.
          </template>

          <template v-else>Wird geladen …</template>
        </p>

        <div class="d-flex flex-wrap ga-2">

          <v-btn
            :disabled="!security || security.sessions === 0"
            :loading="working === 'sessions'"
            prepend-icon="mdi-logout-variant"
            variant="tonal"
            @click="signOut"
          >Überall abmelden</v-btn>

          <v-btn
            :disabled="!security || security.devices.length === 0"
            :loading="working === 'mfa'"
            prepend-icon="mdi-shield-off-outline"
            variant="tonal"
            @click="resetMfa"
          >Zweiten Faktor zurücksetzen</v-btn>
        </div>
      </div>

      <div class="full">
        <div class="form-section-title">Zugang zur App</div>

        <v-btn
          :color="login.blocked ? 'primary' : 'error'"
          :loading="working === 'blocked'"
          :prepend-icon="login.blocked ? 'mdi-account-check-outline' : 'mdi-account-cancel-outline'"
          variant="tonal"
          @click="toggleBlocked"
        >{{ login.blocked ? 'Sperre aufheben' : 'Zugang sperren' }}</v-btn>

        <p class="text-body-small text-medium-emphasis mt-2">
          Ein gesperrter Login kann sich weiter anmelden (z. B. bei anderen Anwendungen), sieht in der App aber nichts mehr.
          Die Daten des Mitglieds bleiben erhalten.
        </p>
      </div>

      <div v-if="history.length > 0" class="full">
        <div class="form-section-title">Verlauf</div>

        <v-list class="pa-0" density="compact">
          <v-list-item
            v-for="(h, i) in history"
            :key="i"
            :subtitle="`${formatDateTime(h.at)} · ${h.by_name}`"
            :title="ACTIONS[h.action] ?? h.action"
          />
        </v-list>
      </div>
    </div>
  </FormDialog>
</template>

<script lang="ts" setup>
  // What an administrator does with a login, without opening Authentik: sign out everywhere, reset the second factor,
  // block the access to the app. (sms-api refuses administrators and service accounts.)
  import { ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'

  export interface LoginInfo { account_id: string, name: string, email: string, blocked: boolean }
  interface Security { sessions: number, devices: { name: string, type: string }[] }

  const ACTIONS: Record<string, string> = {
    approved: 'Freigeschaltet', rejected: 'Abgelehnt', blocked: 'Gesperrt', unblocked: 'Sperre aufgehoben',
    signed_out: 'Überall abgemeldet', mfa_reset: 'Zweiter Faktor zurückgesetzt',
  }

  const props = defineProps<{ login: LoginInfo }>()
  const emit = defineEmits<{ changed: [] }>()

  const session = useSessionStore()
  const notify = useNotify()
  const open = ref(false)
  const security = ref<Security | null>(null)
  const history = ref<{ at: string, action: string, details: unknown, by_name: string }[]>([])
  const working = ref('')
  const base = (extra: Record<string, unknown> = {}) => JSON.stringify({ org: session.org!.id, ...extra })
  const url = (path: string) => `/admin/logins/${props.login.account_id}${path}`
  const formatDateTime = (iso: string) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })

  async function reset () {
    security.value = null
    history.value = []
    try {
      security.value = await api<Security>(`${url('/security')}?org=${session.org!.id}`)
    } catch {
      security.value = { sessions: 0, devices: [] }
    }
    const { data } = await supabase.rpc('login_history', { org: session.org!.id, account: props.login.account_id })
    history.value = (data ?? []) as typeof history.value
  }

  async function run (key: string, task: () => Promise<string>) {
    working.value = key
    try {
      notify.success(await task())
      emit('changed')
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
    } finally {
      working.value = ''
    }
  }

  async function signOut () {
    if (await confirm({ title: 'Überall abmelden?', text: 'Alle angemeldeten Geräte müssen sich neu anmelden.', action: 'Abmelden' })) {
      await run('sessions', async () => {
        const res = await api<{ ended: number }>(url('/sessions/end'), { method: 'POST', body: base() })
        if (security.value) {
          security.value.sessions = 0
        }
        return `${res.ended} Geräte abgemeldet`
      })
    }
  }

  async function resetMfa () {
    if (await confirm({ title: 'Zweiten Faktor zurücksetzen?', text: 'Zum Beispiel nach einem verlorenen Handy. Beim nächsten Anmelden kann ein neuer eingerichtet werden.', action: 'Zurücksetzen' })) {
      await run('mfa', async () => {
        const res = await api<{ removed: number }>(url('/mfa/reset'), { method: 'POST', body: base() })
        if (security.value) {
          security.value.devices = []
        }
        return `${res.removed} Geräte entfernt`
      })
    }
  }

  async function toggleBlocked () {
    const to = !props.login.blocked
    if (!to || await confirm({ title: 'Zugang sperren?', text: 'Die Person sieht in der App nichts mehr. Das lässt sich jederzeit aufheben.', action: 'Sperren' })) {
      await run('blocked', async () => {
        await api(url('/blocked'), { method: 'POST', body: base({ blocked: to }) })
        open.value = false
        return to ? 'Zugang gesperrt' : 'Sperre aufgehoben'
      })
    }
  }
</script>
