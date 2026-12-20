<template>
  <v-card v-if="entries.length > 0" data-test="website-consent" variant="flat">
    <v-card-item
      subtitle="Die Website des Stammes nennt Namen nur, wenn du zustimmst; für deine Kinder entscheidest du. Sonst steht dort nichts über euch: keine Fotos, keine Kontaktdaten."
      title="Auf der Website"
    />

    <v-list lines="three">
      <template v-for="(e, i) in entries" :key="e.person_id">
        <v-divider v-if="i > 0" />

        <v-list-item :data-test="`website-person-${e.first_name}`">
          <v-list-item-title class="font-weight-medium">{{ e.first_name }} {{ e.last_name }}</v-list-item-title>

          <v-list-item-subtitle class="text-wrap">
            {{ e.places.length > 0 ? `Erscheint bei: ${e.places.join(', ')}` : 'Steht im Moment an keiner Stelle der Website.' }}
          </v-list-item-subtitle>

          <div class="d-flex flex-wrap align-center ga-4 mt-2">
            <v-switch
              color="primary"
              data-test="website-consent-switch"
              density="compact"
              hide-details
              label="Name auf der Website zeigen"
              :model-value="e.consent"
              @update:model-value="v => save(e, { consent: !!v })"
            />

            <v-select
              data-test="website-name-format"
              density="compact"
              :disabled="!e.consent"
              hide-details
              :items="nameFormats(e)"
              label="So"
              :model-value="e.name_format"
              style="max-width: 280px;"
              @update:model-value="v => save(e, { name_format: v })"
            >
              <template #item="{ props: item, item: option }">
                <v-list-item v-bind="item" :subtitle="option.subtitle" />
              </template>
            </v-select>
          </div>

          <p class="text-body-small mt-2" data-test="website-preview">
            {{ e.consent ? `Auf der Website: „${websiteName(e, e.name_format)}“` : 'Auf der Website: kein Name' }}
          </p>
        </v-list-item>
      </template>
    </v-list>
  </v-card>
</template>

<script lang="ts" setup>
  // Mein Konto → Auf der Website (#276): for oneself and the children, whether and how the name appears on the public website (Website-API, #275).
  import { onMounted, ref } from 'vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { type NameFormat, nameFormats, websiteName } from '@/utils/website'

  interface Entry {
    person_id: string
    first_name: string
    last_name: string
    nickname: string
    consent: boolean
    name_format: NameFormat
    places: string[]
  }

  const session = useSessionStore()
  const notify = useNotify()
  const entries = ref<Entry[]>([])

  async function load () {
    const { data } = await supabase.rpc('my_website_entries', { org: session.org!.id })
    entries.value = (data ?? []) as Entry[]
  }

  async function save (e: Entry, change: Partial<Pick<Entry, 'consent' | 'name_format'>>) {
    const next = { ...e, ...change }
    const { error } = await supabase.from('person_website').upsert({
      organization_id: session.org!.id, person_id: e.person_id, consent: next.consent, name_format: next.name_format, updated_at: new Date().toISOString(),
    })
    if (error) {
      notify.error(describeError(error))
      return
    }
    Object.assign(e, change)
    notify.success(change.consent === false ? 'Name kommt beim nächsten Bau von der Website' : 'Gespeichert')
  }

  onMounted(load)
</script>
