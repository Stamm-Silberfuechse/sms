<template>
  <v-dialog v-model="open" max-width="520">
    <v-card data-test="incident-dialog" title="Vorfall eintragen">
      <v-card-subtitle class="text-wrap">z. B. Verletzung, Medikament gegeben, Heimweh, Absprache mit Eltern. Wird verschlüsselt gespeichert und nicht mehr geändert.</v-card-subtitle>

      <v-card-text class="d-flex flex-column ga-3">
        <v-text-field
          v-if="participants.length === 0"
          v-model="whoText"
          data-test="incident-person-name"
          hide-details
          label="Wer (leer: allgemein)"
        />

        <v-autocomplete
          v-else
          v-model="who"
          clearable
          data-test="incident-person"
          hide-details
          item-title="name"
          item-value="key"
          :items="people"
          label="Wer (leer: allgemein)"
        />

        <v-text-field
          v-model="when"
          data-test="incident-time"
          hide-details
          label="Wann"
          type="datetime-local"
        />

        <v-textarea
          v-model="text"
          auto-grow
          counter="4000"
          data-test="incident-text"
          label="Was ist passiert, was wurde getan?"
          rows="3"
        />
      </v-card-text>

      <v-card-actions>
        <v-spacer />
        <v-btn text="Abbrechen" variant="text" @click="open = false" />

        <v-btn
          color="primary"
          data-test="incident-save"
          :disabled="!text.trim() || text.length > 4000 || !when"
          :loading="saving"
          text="Eintragen"
          variant="flat"
          @click="save"
        />
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
  // A new incident (#285): who (optional), when, what. Saved by the caller (offline: in the Fahrtenmappe and the outbox).
  import type { IncidentInput, OfflineParticipant } from '@/types/offline'
  import { format } from 'date-fns'
  import { computed, ref, watch } from 'vue'
  import { participantKey } from '@/utils/offlineView'

  const props = defineProps<{ participants: OfflineParticipant[], onSave: (input: IncidentInput) => Promise<boolean> }>()
  const open = defineModel<boolean>({ default: false })

  const who = ref<string | null>(null)
  const whoText = ref('')
  const when = ref('')
  const text = ref('')
  const saving = ref(false)

  const people = computed(() => props.participants.map(p => ({ key: participantKey(p), name: `${p.first_name} ${p.last_name}` })))

  watch(open, value => {
    if (value) {
      who.value = null
      whoText.value = ''
      when.value = format(new Date(), 'yyyy-MM-dd\'T\'HH:mm')
      text.value = ''
    }
  })

  async function save () {
    saving.value = true
    try {
      const participant = props.participants.find(p => participantKey(p) === who.value) ?? null
      if (await props.onSave({ participant, name: whoText.value.trim(), occurredAt: new Date(when.value).toISOString(), text: text.value.trim() })) {
        open.value = false
      }
    } finally {
      saving.value = false
    }
  }
</script>
