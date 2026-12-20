<template>
  <v-card v-if="session.can('health.write')" data-test="event-health-access" variant="flat">
    <v-card-item prepend-icon="mdi-heart-pulse" title="Gesundheitsdaten einsehen">
      <v-card-subtitle class="text-wrap">
        Wer hier steht, sieht die Gesundheitsdaten und Notfallkontakte der Angemeldeten und der Gruppen dieses Termins, nur lesend,
        bis {{ until }}. Gruppenleitungen sehen ihre Gruppen ohnehin.
      </v-card-subtitle>
    </v-card-item>

    <div class="px-4 pb-2">
      <v-autocomplete
        v-model="picked"
        density="compact"
        hide-details
        item-title="name"
        item-value="id"
        :items="candidates"
        label="Person hinzufügen"
        prepend-inner-icon="mdi-account-plus-outline"
        style="max-width: 320px;"
        @update:model-value="add"
      />
    </div>

    <v-list density="compact">
      <v-list-item v-for="g in grants" :key="g.person_id" data-test="health-grant" :title="g.name">
        <template #append>
          <v-btn
            :aria-label="`Einsicht für ${g.name} beenden`"
            icon="mdi-close"
            size="small"
            variant="text"
            @click="remove(g.person_id)"
          />
        </template>
      </v-list-item>

      <v-list-item v-if="grants.length === 0" class="text-medium-emphasis" title="Niemand außer der Stammesführung und den Gruppenleitungen." />
    </v-list>
  </v-card>
</template>

<script lang="ts" setup>
  // Event page (#248): the Stammesführung hands out the right to read the participants' health data for this event only
  // (until seven days after it ended). Without it only people with the health permission and the leaders of a group see them.
  import type { Event } from '@/types/db'
  import { addDays, format } from 'date-fns'
  import { computed, onMounted, ref } from 'vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'

  const props = defineProps<{ event: Event }>()
  const session = useSessionStore()
  const notify = useNotify()

  interface Grant { person_id: string, name: string }
  const grants = ref<Grant[]>([])
  const people = ref<{ id: string, name: string }[]>([])
  const picked = ref<string | null>(null)

  const until = computed(() => format(addDays(new Date(props.event.ends_at ?? props.event.starts_at), 7), 'dd.MM.yyyy'))
  const candidates = computed(() => people.value.filter(p => !grants.value.some(g => g.person_id === p.id)))

  async function load () {
    if (!session.can('health.write')) return
    const [g, p] = await Promise.all([
      supabase.from('event_health_access').select('person_id, person:persons(first_name, last_name)').eq('event_id', props.event.id),
      supabase.from('persons').select('id, first_name, last_name').eq('organization_id', props.event.organization_id).neq('status', 'former').order('last_name'),
    ])
    if (g.error || p.error) {
      notify.error(describeError(g.error ?? p.error))
      return
    }
    grants.value = (g.data ?? []).map(r => {
      const person = r.person as unknown as { first_name: string, last_name: string } | null
      return { person_id: r.person_id as string, name: person ? `${person.first_name} ${person.last_name}` : 'Unbekannt' }
    })
    people.value = (p.data ?? []).map(r => ({ id: r.id as string, name: `${r.first_name} ${r.last_name}` }))
  }

  async function add (id: string | null) {
    if (!id) return
    const { error } = await supabase.from('event_health_access').insert({ organization_id: props.event.organization_id, event_id: props.event.id, person_id: id })
    picked.value = null
    if (error) {
      notify.error(describeError(error))
      return
    }
    await load()
  }

  async function remove (personId: string) {
    const { error } = await supabase.from('event_health_access').delete().eq('event_id', props.event.id).eq('person_id', personId)
    if (error) {
      notify.error(describeError(error))
      return
    }
    await load()
  }

  onMounted(load)
</script>
