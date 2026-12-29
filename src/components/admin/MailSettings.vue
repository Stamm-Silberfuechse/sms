<template>
  <v-form ref="form" class="pa-4 pa-sm-6" @submit.prevent="save">
    <v-alert
      v-if="loaded && !delivery.own"
      class="mb-4"
      data-test="mail-fallback"
      density="compact"
      type="info"
      variant="tonal"
    >
      Kein eigener Mailserver eingetragen: Mails gehen über die Einstellungen des Servers
      ({{ delivery.host || 'keiner eingetragen' }}).
    </v-alert>

    <v-alert
      v-if="loaded && delivery.dry_run"
      class="mb-4"
      data-test="mail-dry-run"
      density="compact"
      type="warning"
      variant="tonal"
    >
      Testmodus: Es wird nichts wirklich verschickt. Newsletter, Einladungen und Benachrichtigungen werden nur als versendet
      markiert.{{ delivery.own ? ' Schalte unten den Testmodus aus.' : ' Trage unten einen Mailserver ein.' }}
    </v-alert>

    <div class="form-grid">
      <div class="form-section-title full">Absendeadressen</div>

      <div class="full text-medium-emphasis text-body-small mt-n2">
        Unter diesen Namen und Adressen gehen Rundmails raus; die erste verschickt auch Einladungen und Anmeldebestätigungen.
        Der Mailserver muss das Senden mit diesen Adressen erlauben.
      </div>

      <!-- in the columns of the form; on phones a line keeps the pairs apart (#124) -->
      <template v-for="(s, i) in senders" :key="i">
        <v-divider v-if="i > 0" class="full d-sm-none" />

        <v-text-field v-model="s.name" data-test="sender-name" label="Name" :rules="[required]" />

        <v-text-field
          v-model="s.address"
          data-test="sender-address"
          label="Adresse"
          :rules="[required, email]"
          type="email"
        >
          <template v-if="senders.length > 1" #append-inner>
            <v-btn
              aria-label="Absendeadresse entfernen"
              density="compact"
              icon="mdi-close"
              size="small"
              variant="text"
              @click="senders.splice(i, 1)"
            />
          </template>
        </v-text-field>
      </template>

      <div class="full">
        <v-btn prepend-icon="mdi-plus" size="small" variant="text" @click="senders.push({ key: '', name: '', address: '' })">Absendeadresse</v-btn>
      </div>

      <div class="form-section-title full">Mailserver (SMTP)</div>

      <v-text-field v-model="server.host" label="Server" placeholder="smtp.example.org" :rules="[hostRule]" />

      <div class="d-flex ga-3">
        <v-select v-model="server.security" :items="SECURITY" label="Verschlüsselung" @update:model-value="suggestPort" />
        <v-text-field v-model.number="server.port" label="Port" max-width="110" type="number" />
      </div>

      <v-text-field v-model="server.username" autocomplete="off" label="Anmeldename" />

      <v-text-field
        v-model="password"
        autocomplete="new-password"
        :hint="passwordHint"
        label="Passwort"
        persistent-hint
        :placeholder="server.has_password ? '••••••••' : ''"
        type="password"
      >
        <template v-if="server.has_password" #append-inner>
          <v-btn
            aria-label="Gespeichertes Passwort entfernen"
            density="compact"
            icon="mdi-delete-outline"
            size="small"
            title="Gespeichertes Passwort entfernen"
            variant="text"
            @click="removePassword = true; password = ''"
          />
        </template>
      </v-text-field>

      <v-text-field
        v-model="server.reply_to"
        label="Antworten an (optional)"
        placeholder="info@example.org"
        :rules="[optionalEmail]"
        type="email"
      />

      <v-switch
        v-model="server.dry_run"
        class="full"
        color="warning"
        :disabled="!server.host"
        :hint="server.host ? 'Die Adressen werden ermittelt und Mails als versendet markiert, aber nichts verlässt den Server.' : 'Gilt nur für einen eigenen Mailserver; ohne ihn entscheiden die Einstellungen des Servers.'"
        label="Testmodus (nichts wirklich versenden)"
        persistent-hint
      />
    </div>

    <v-alert
      v-if="testResult"
      class="mt-4"
      density="compact"
      :type="testResult.ok ? 'success' : 'error'"
      variant="tonal"
    >
      {{ testResult.text }}
    </v-alert>

    <div class="d-flex flex-wrap ga-2 mt-6">
      <v-btn
        :disabled="!server.configured || !server.host"
        :loading="busy === 'test'"
        prepend-icon="mdi-lan-connect"
        variant="text"
        @click="test(false)"
      >
        Verbindung prüfen
      </v-btn>

      <v-btn
        :disabled="!server.configured || !server.host"
        :loading="busy === 'send'"
        prepend-icon="mdi-email-fast-outline"
        variant="text"
        @click="test(true)"
      >
        Testmail an mich
      </v-btn>

      <v-spacer />

      <v-btn
        color="primary"
        :disabled="!loaded"
        :loading="busy === 'save'"
        type="submit"
        variant="flat"
      >Speichern</v-btn>
    </div>

    <p v-if="server.updated_at" class="text-body-small text-medium-emphasis mt-3 mb-0">
      Zuletzt geändert {{ formatDateTime(server.updated_at) }}. Das Passwort wird verschlüsselt gespeichert und nie wieder angezeigt.
    </p>
  </v-form>
</template>

<script lang="ts" setup>
  // Mail settings of the organization: the senders (organizations.settings.mail_senders) and its own SMTP server
  // (sms-api /api/admin/mail-settings; the password is write-only and stored encrypted).
  import { computed, onMounted, reactive, ref } from 'vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'
  import { formatDateTime } from '@/utils/format'
  import { toKey } from '@/utils/keys'

  interface Server {
    configured: boolean
    host: string
    port: number
    security: 'starttls' | 'tls' | 'none'
    username: string
    has_password: boolean
    password_readable: boolean
    dry_run: boolean
    reply_to: string
    updated_at?: string
  }

  const SECURITY = [
    { value: 'starttls', title: 'STARTTLS (meist Port 587)' },
    { value: 'tls', title: 'SSL/TLS (meist Port 465)' },
    { value: 'none', title: 'Keine (nur im eigenen Netz)' },
  ]
  const PORTS: Record<string, number> = { starttls: 587, tls: 465, none: 25 }

  const emit = defineEmits<{ saved: [] }>()
  const session = useSessionStore()
  const notify = useNotify()
  const form = ref<{ validate: () => Promise<{ valid: boolean }> }>()
  const loaded = ref(false)
  const busy = ref('')
  const senders = ref<Array<{ key: string, name: string, address: string }>>([])
  const server = reactive<Server>({
    configured: false, host: '', port: 587, security: 'starttls', username: '', has_password: false, password_readable: true, dry_run: true, reply_to: '',
  })
  const delivery = ref({ own: false, host: '', dry_run: true })
  const password = ref('')
  const removePassword = ref(false)
  const testResult = ref<{ ok: boolean, text: string } | null>(null)

  const required = (v: string) => !!v?.trim() || 'Bitte ausfüllen'
  const email = (v: string) => /^[^@\s]+@[^\s@][^\s.@]*\.[^\s@]+$/.test(v ?? '') || 'Keine gültige Adresse'
  const optionalEmail = (v: string) => !v || email(v)
  const hostRule = (v: string) => !v || /^[a-z0-9.-]+$/i.test(v.trim()) || 'Nur der Name des Servers, z. B. smtp.example.org'
  const passwordHint = computed(() => {
    if (removePassword.value) {
      return 'Wird beim Speichern entfernt.'
    }
    if (server.has_password && !server.password_readable) {
      return 'Das gespeicherte Passwort lässt sich nicht mehr lesen – bitte neu eingeben.'
    }
    return server.has_password ? 'Gespeichert. Leer lassen, um es zu behalten.' : 'Wird verschlüsselt gespeichert.'
  })

  function suggestPort (security: string) {
    if (Object.values(PORTS).includes(server.port)) {
      server.port = PORTS[security] ?? server.port
    }
  }

  async function load () {
    const orgId = session.org!.id
    const [org, settings] = await Promise.all([
      supabase.from('organizations').select('name, settings').eq('id', orgId).single(),
      api<Server & { fallback: { host: string, dry_run: boolean }, delivery: { own: boolean, host: string, dry_run: boolean } }>(`/admin/mail-settings?org=${orgId}`).catch(() => null),
    ])
    senders.value = (org.data?.settings?.mail_senders ?? []).map((s: object) => ({ ...s }))
    if (senders.value.length === 0) {
      senders.value.push({ key: '', name: org.data?.name ?? '', address: '' })
    }
    if (settings) {
      const { fallback: _fallback, delivery: d, ...rest } = settings
      Object.assign(server, rest)
      delivery.value = d
    }
    password.value = ''
    removePassword.value = false
    loaded.value = !org.error && !!settings
  }

  async function save () {
    if (!(await form.value!.validate()).valid) {
      return
    }
    busy.value = 'save'
    testResult.value = null
    try {
      const orgId = session.org!.id
      const { data: current } = await supabase.from('organizations').select('settings').eq('id', orgId).single()
      const used = new Set<string>()
      const list = senders.value.map(s => {
        const key = s.key || toKey(s.name, used)
        used.add(key)
        return { key, name: s.name.trim(), address: s.address.trim() }
      })
      const { error } = await supabase.from('organizations').update({ settings: { ...current?.settings, mail_senders: list } }).eq('id', orgId)
      if (error) {
        throw error
      }
      await api('/admin/mail-settings', {
        method: 'PUT',
        body: JSON.stringify({
          org: orgId, host: server.host.trim(), port: server.port, security: server.security, username: server.username,
          dry_run: server.dry_run, reply_to: server.reply_to,
          ...(password.value ? { password: password.value } : (removePassword.value ? { password: '' } : {})),
        }),
      })
      notify.success('Gespeichert')
      emit('saved')
      await load()
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : describeError(error as Error))
    } finally {
      busy.value = ''
    }
  }

  async function test (send: boolean) {
    busy.value = send ? 'send' : 'test'
    testResult.value = null
    try {
      const res = await api<{ ok: boolean, error?: string, sent?: boolean, to?: string }>('/admin/mail-settings/test', {
        method: 'POST', body: JSON.stringify({ org: session.org!.id, send }),
      })
      testResult.value = res.ok
        ? { ok: true, text: res.sent ? `Verbindung ok, Testmail an ${res.to} verschickt.` : (res.error ?? 'Verbindung und Anmeldung ok.') }
        : { ok: false, text: res.error ?? 'Das hat nicht geklappt.' }
    } catch (error) {
      testResult.value = { ok: false, text: error instanceof ApiError ? error.message : 'Das hat nicht geklappt.' }
    } finally {
      busy.value = ''
    }
  }

  onMounted(load)
</script>
