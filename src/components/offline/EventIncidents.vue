<template>
  <v-card v-if="allowed" data-test="event-incidents" variant="flat">
    <v-card-item prepend-icon="mdi-clipboard-pulse-outline" title="Vorfälle">
      <v-card-subtitle class="text-wrap">nur für die Leitung der Gruppen des Termins; auch offline in der Fahrtenmappe</v-card-subtitle>

      <template #append>
        <v-btn data-test="incident-add" prepend-icon="mdi-plus" variant="text" @click="adding = true">Eintragen</v-btn>
      </template>
    </v-card-item>

    <v-list lines="three">
      <v-list-item
        v-for="i in incidents"
        :key="i.id"
        data-test="incident"
        prepend-icon="mdi-note-text-outline"
        :subtitle="`${formatDateTime(i.occurred_at)}${i.person_name ? ` · ${i.person_name}` : ''}`"
      >
        <div class="text-body-medium" style="white-space: pre-line;">{{ i.text ?? 'nicht lesbar' }}</div>
      </v-list-item>

      <v-list-item v-if="incidents.length === 0" class="text-medium-emphasis" title="Noch nichts eingetragen." />
    </v-list>

    <OfflineIncidentDialog v-model="adding" :on-save="add" :participants="[]" />
  </v-card>
</template>

<script lang="ts" setup>
  // Event page (#285): the incidents of the event for its direct leaders, online; offline they are noted in the Fahrtenmappe.
  import type { Event } from '@/types/db'
  import type { IncidentInput } from '@/types/offline'
  import { onMounted, ref } from 'vue'
  import OfflineIncidentDialog from '@/components/offline/OfflineIncidentDialog.vue'
  import { useNotify } from '@/composables/notify'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'
  import { formatDateTime } from '@/utils/format'

  interface Incident { id: string, person_name: string, occurred_at: string, text: string | null }

  const props = defineProps<{ event: Event & { groups: string[] } }>()

  const session = useSessionStore()
  const notify = useNotify()
  const allowed = ref(false)
  const adding = ref(false)
  const incidents = ref<Incident[]>([])

  async function load () {
    try {
      incidents.value = await api<Incident[]>(`/offline/events/${props.event.id}/incidents`)
      allowed.value = true
    } catch (error) {
      allowed.value = false
      if (!(error instanceof ApiError && error.status === 403)) {
        console.error(error)
      }
    }
  }

  async function add (input: IncidentInput) {
    try {
      await api(`/offline/events/${props.event.id}/incidents`, {
        method: 'POST',
        body: JSON.stringify({ id: crypto.randomUUID(), person_name: input.name, occurred_at: input.occurredAt, text: input.text }),
      })
      await load()
      return true
    } catch (error) {
      notify.error(error instanceof Error ? error.message : String(error))
      return false
    }
  }

  onMounted(() => {
    if (props.event.groups.some(g => session.ledGroups.has(g))) {
      void load()
    }
  })
</script>
