<template>
  <v-dialog v-model="model" max-width="520" :persistent="saving">
    <v-card data-test="feedback-dialog" title="Feedback an die Entwicklung">
      <v-card-text class="d-flex flex-column ga-4">
        <v-btn-toggle
          v-model="kind"
          color="primary"
          data-test="feedback-kind"
          divided
          mandatory
          variant="outlined"
        >
          <v-btn v-for="k in TICKET_KINDS" :key="k.value" :prepend-icon="k.icon" :value="k.value">{{ k.title }}</v-btn>
        </v-btn-toggle>

        <v-textarea
          v-model="message"
          auto-grow
          counter="4000"
          data-test="feedback-message"
          hide-details="auto"
          label="Was möchtest du melden?"
          maxlength="4000"
          rows="4"
        />

        <p class="text-body-small text-medium-emphasis mb-0">
          Mitgeschickt werden dein Name, die Seite, auf der du gerade bist ({{ page }}), die App-Version und dein Browser.
        </p>
      </v-card-text>

      <v-card-actions>
        <v-spacer />
        <v-btn :disabled="saving" @click="model = false">Abbrechen</v-btn>

        <v-btn
          color="primary"
          data-test="feedback-send"
          :disabled="message.trim() === ''"
          :loading="saving"
          variant="flat"
          @click="send"
        >Senden</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
  import type { TicketKind } from '@/types/db'
  import { computed, ref, watch } from 'vue'
  import { useRoute } from 'vue-router'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { TICKET_KINDS } from '@/utils/tickets'
  import { appVersion, versionLabel } from '@/utils/version'

  const model = defineModel<boolean>({ required: true })

  const session = useSessionStore()
  const route = useRoute()
  const notify = useNotify()
  const kind = ref<TicketKind>('fehler')
  const message = ref('')
  const saving = ref(false)

  const page = computed(() => route.fullPath)

  // a fresh, empty form each time it opens
  watch(model, open => {
    if (open) {
      message.value = ''
      kind.value = 'fehler'
    }
  })

  async function send () {
    saving.value = true
    const { error } = await supabase.from('tickets').insert({
      organization_id: session.org!.id,
      kind: kind.value,
      message: message.value.trim(),
      page_url: window.location.href.slice(0, 1000),
      app_version: versionLabel(appVersion),
      user_agent: navigator.userAgent.slice(0, 400),
    })
    saving.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    model.value = false
    notify.success('Danke, dein Feedback ist angekommen.')
  }
</script>
