<template>
  <v-card v-if="info?.allowed && !over" data-test="offline-card" variant="flat">
    <v-card-item prepend-icon="mdi-briefcase-lock-outline" title="Fahrtenmappe für unterwegs">
      <v-card-subtitle class="text-wrap">nur für die Leitung der Gruppen des Termins</v-card-subtitle>
    </v-card-item>

    <v-card-text class="pt-0">
      Die Daten der Teilnehmenden (Notfallkontakte, Erziehungsberechtigte, Gesundheit, Anmeldung, Fotoerlaubnis) verschlüsselt auf
      diesem Gerät, zu öffnen nur mit deinem Passkey, auch ohne Internet. Gültig vom {{ formatDateTime(info.valid_from) }} bis
      {{ formatDateTime(info.valid_until) }}; danach löscht die App sie.
    </v-card-text>

    <v-alert
      v-if="support === 'no'"
      class="mx-4 mb-2"
      data-test="offline-unsupported"
      density="compact"
      type="info"
      variant="tonal"
    >{{ UNSUPPORTED }}</v-alert>

    <v-alert
      v-if="error"
      class="mx-4 mb-2"
      data-test="offline-error"
      density="compact"
      type="error"
      variant="tonal"
    >{{ error }}</v-alert>

    <v-card-text v-if="record" class="pt-0" data-test="offline-saved">
      <v-icon class="mr-1" color="success" icon="mdi-check-circle-outline" size="small" />
      Auf diesem Gerät gespeichert, Stand {{ formatDateTime(record.createdAt) }}, {{ record.persons }} Personen.
    </v-card-text>

    <v-card-actions class="flex-wrap">
      <template v-if="record">
        <v-btn
          color="primary"
          data-test="offline-open"
          prepend-icon="mdi-briefcase-outline"
          :to="{ name: 'offline-bundle', params: { id: record.id } }"
          variant="flat"
        >Öffnen</v-btn>

        <v-btn
          data-test="offline-refresh"
          :disabled="!canSave"
          :loading="saving"
          prepend-icon="mdi-refresh"
          variant="text"
          @click="save"
        >Aktualisieren</v-btn>

        <v-btn
          color="error"
          data-test="offline-remove"
          prepend-icon="mdi-delete-outline"
          variant="text"
          @click="removeIt"
        >Vom Gerät löschen</v-btn>
      </template>

      <v-btn
        v-else
        color="primary"
        data-test="offline-save"
        :disabled="!canSave"
        :loading="saving"
        prepend-icon="mdi-fingerprint"
        variant="flat"
        @click="save"
      >Für unterwegs speichern</v-btn>

      <span v-if="!info.open" class="text-body-small text-medium-emphasis ml-2">ab {{ formatDateTime(info.valid_from) }} möglich</span>
    </v-card-actions>
  </v-card>
</template>

<script lang="ts" setup>
  // Event page (#284): the leaders of the event's groups save the Fahrtenmappe on this device. Saving makes the passkey the
  // first time; the content is encrypted with it before it is stored. Shown only to direct leaders and until the window ends.
  import type { Event } from '@/types/db'
  import { computed, onMounted, ref } from 'vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { supabase } from '@/plugins/supabase'
  import { useOfflineStore } from '@/stores/offline'
  import { useSessionStore } from '@/stores/session'
  import { formatDateTime } from '@/utils/format'
  import { prfSupport, UNSUPPORTED } from '@/utils/passkey'

  interface Allowed { allowed: boolean, open: boolean, valid_from: string, valid_until: string }

  const props = defineProps<{ event: Event & { groups: string[] } }>()

  const session = useSessionStore()
  const offline = useOfflineStore()
  const notify = useNotify()
  const info = ref<Allowed | null>(null)
  const support = ref<'yes' | 'no' | 'maybe'>('maybe')
  const saving = ref(false)
  const error = ref('')

  const record = computed(() => offline.byEvent(props.event.id))
  const over = computed(() => !!info.value && Date.parse(info.value.valid_until) <= Date.now())
  const canSave = computed(() => !!info.value?.open && support.value !== 'no')

  async function save () {
    saving.value = true
    error.value = ''
    try {
      await offline.save(props.event.id, session.accountId, session.name || session.email)
      notify.success('Fahrtenmappe auf diesem Gerät gespeichert')
    } catch (error_) {
      error.value = error_ instanceof Error ? error_.message : String(error_)
    } finally {
      saving.value = false
    }
  }

  async function removeIt () {
    if (!record.value || !(await confirm({ title: 'Fahrtenmappe vom Gerät löschen?', text: 'Du kannst sie hier jederzeit neu speichern.', action: 'Löschen' }))) {
      return
    }
    await offline.remove(record.value.id)
    notify.success('Fahrtenmappe gelöscht')
  }

  onMounted(async () => {
    // only who leads a group of the event (or one above it) can be a direct leader: ask the server only then
    if (!props.event.groups.some(g => session.ledGroups.has(g))) {
      return
    }
    const [{ data }] = await Promise.all([
      supabase.rpc('offline_allowed', { event: props.event.id }),
      offline.loaded && offline.accountId === session.accountId ? Promise.resolve() : offline.load(session.accountId),
    ])
    info.value = data as Allowed | null
    support.value = await prfSupport()
  })
</script>
