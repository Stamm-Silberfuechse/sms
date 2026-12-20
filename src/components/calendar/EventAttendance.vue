<template>
  <v-card v-if="reader" variant="flat">
    <v-card-item title="Teilnahme">
      <v-card-subtitle v-if="reader">{{ present }} von {{ people.length }} waren da</v-card-subtitle>

      <template v-if="reader && event.series_id" #append>
        <v-btn
          prepend-icon="mdi-table-check"
          :to="{ name: 'series-attendance', params: { id: event.series_id } }"
          variant="text"
        >Alle Termine der Reihe</v-btn>
      </template>
    </v-card-item>

    <!-- organizers: the members of the event's groups (and guests) to tick -->
    <template v-if="reader">
      <div v-if="manager" class="d-flex flex-wrap align-center ga-2 px-4">
        <v-autocomplete
          v-model="guest"
          density="compact"
          hide-details
          item-title="name"
          item-value="id"
          :items="guestItems"
          label="Weitere Person"
          prepend-inner-icon="mdi-account-plus-outline"
          style="max-width: 320px;"
          @update:model-value="addGuest"
        />

        <v-spacer />

        <v-btn :disabled="people.every(p => p.attended)" prepend-icon="mdi-account-multiple-check-outline" variant="text" @click="markAll">
          Alle waren da
        </v-btn>
      </div>

      <v-list density="compact">
        <v-list-item
          v-for="p in people"
          :key="p.id"
          :subtitle="p.guest ? 'nicht in den Gruppen des Termins' : undefined"
          :title="p.name"
          :to="{ name: 'member', params: { id: p.id } }"
        >
          <template #append>
            <!-- not the member link: stop it from reaching the list item (no prevent: the box must toggle) -->
            <div @click.stop>
              <v-checkbox-btn
                :aria-label="`${p.name} war da`"
                color="success"
                :disabled="!manager"
                :model-value="p.attended"
                @update:model-value="set(p, !!$event)"
              />
            </div>
          </template>
        </v-list-item>

        <v-list-item v-if="!loading && people.length === 0" class="text-medium-emphasis" title="Der Termin hat keine Gruppen. Personen über „Weitere Person“ eintragen." />
      </v-list>
    </template>

  </v-card>
</template>

<script lang="ts" setup>
  // Who was at an event without registration (e.g. a group meeting): the members of its groups
  // (with subgroups) and guests, ticked by the organizers. Only leaders see it (attendance.read, leaders of the
  // event's groups or of the person); members and families don't.
  import type { Event, EventAttendance } from '@/types/db'
  import { computed, onMounted, ref } from 'vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { withDescendants } from '@/utils/groups'

  interface Person { id: string, name: string, attended: boolean, guest: boolean }
  type PersonRef = { id: string, first_name: string, last_name: string } | null

  const props = defineProps<{ event: Event & { groups: string[] } }>()

  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notify = useNotify()

  // ticking needs reading: attendance.read with registrations.write, or leading one of the groups
  const manager = computed(() => (session.can('registrations.write') && session.can('attendance.read')) || props.event.groups.some(g => session.ledGroups.has(g)))
  const reader = computed(() => manager.value || session.can('attendance.read'))
  const people = ref<Person[]>([])
  const loading = ref(true)
  const guest = ref<string | null>(null)
  const guestItems = ref<{ id: string, name: string }[]>([])

  const present = computed(() => people.value.filter(p => p.attended).length)
  const name = (p: NonNullable<PersonRef>) => `${p.first_name} ${p.last_name}`

  async function load () {
    const groupIds = withDescendants(organization.tree, props.event.groups)
    const [members, attendance] = await Promise.all([
      groupIds.length > 0 && reader.value
        ? supabase.from('group_memberships').select('person:persons(id, first_name, last_name)').in('group_id', groupIds)
        : Promise.resolve({ data: [], error: null }),
      supabase.from('event_attendance').select('person_id, attended, person:persons(id, first_name, last_name)').eq('event_id', props.event.id),
    ])
    loading.value = false
    const error = members.error ?? attendance.error
    if (error) {
      notify.error(describeError(error))
      return
    }
    const byId = new Map<string, Person>()
    for (const m of (members.data ?? []) as unknown as { person: PersonRef }[]) {
      if (m.person) {
        byId.set(m.person.id, { id: m.person.id, name: name(m.person), attended: false, guest: false })
      }
    }
    for (const a of (attendance.data ?? []) as unknown as (Pick<EventAttendance, 'person_id' | 'attended'> & { person: PersonRef })[]) {
      const known = byId.get(a.person_id)
      if (known) {
        known.attended = a.attended
      } else if (a.person) {
        byId.set(a.person_id, { id: a.person_id, name: name(a.person), attended: a.attended, guest: true })
      }
    }
    people.value = [...byId.values()].toSorted((a, b) => a.name.localeCompare(b.name, 'de'))
  }

  async function set (p: Person, attended: boolean) {
    // shown at once, undone if saving fails
    p.attended = attended
    const { error } = attended
      ? await supabase.from('event_attendance').upsert({ organization_id: props.event.organization_id, event_id: props.event.id, person_id: p.id, attended: true })
      : await supabase.from('event_attendance').delete().eq('event_id', props.event.id).eq('person_id', p.id)
    if (error) {
      p.attended = !attended
      notify.error(describeError(error))
    }
  }

  async function markAll () {
    const missing = people.value.filter(p => !p.attended)
    const { error } = await supabase.from('event_attendance').upsert(missing.map(p => ({
      organization_id: props.event.organization_id, event_id: props.event.id, person_id: p.id, attended: true,
    })))
    if (error) {
      notify.error(describeError(error))
      return
    }
    for (const p of missing) {
      p.attended = true
    }
    notify.success(`${missing.length} als da markiert`)
  }

  async function addGuest (id: string | null) {
    const item = guestItems.value.find(g => g.id === id)
    if (!item) {
      return
    }
    const p: Person = { id: item.id, name: item.name, attended: false, guest: true }
    await set(p, true)
    if (p.attended && !people.value.some(x => x.id === p.id)) {
      people.value = [...people.value, p].toSorted((a, b) => a.name.localeCompare(b.name, 'de'))
    }
    guest.value = null
  }

  onMounted(async () => {
    await load()
    if (manager.value) {
      const { data } = await supabase.from('persons').select('id, first_name, last_name').eq('organization_id', props.event.organization_id).neq('status', 'former').order('last_name')
      guestItems.value = (data ?? []).map(p => ({ id: p.id as string, name: `${p.first_name} ${p.last_name}` }))
    }
  })
</script>
