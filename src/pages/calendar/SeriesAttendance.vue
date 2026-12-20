<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'calendar' }" :title="title ? `Anwesenheit: ${title}` : 'Anwesenheit'" />

    <v-card v-if="!loading && !reader" variant="flat">
      <v-card-text class="text-medium-emphasis">Die Anwesenheit sehen die Leitung der Gruppen und wer Anmeldungen verwaltet.</v-card-text>
    </v-card>

    <v-card v-else variant="flat">
      <v-card-item>
        <v-card-subtitle class="text-wrap">
          Die letzten {{ dates.length }} Termine. Ein Klick auf ein Feld trägt ein, wer da war.
        </v-card-subtitle>
      </v-card-item>

      <div class="scroll">
        <table class="grid">
          <thead>
            <tr>
              <th class="name">Name</th>

              <th v-for="d in dates" :key="d.id" class="date">
                <router-link :to="{ name: 'event', params: { id: d.id } }">
                  <div class="text-label-small text-medium-emphasis">{{ format(parseISO(d.starts_at), 'EEE', { locale: de }) }}</div>
                  <div>{{ format(parseISO(d.starts_at), 'd.M.') }}</div>
                </router-link>

                <div class="text-label-small text-medium-emphasis">{{ presentAt(d.id) }}</div>
              </th>

              <th class="total">Gesamt</th>
            </tr>
          </thead>

          <tbody>
            <template v-for="(p, i) in people" :key="p.id">
              <tr v-if="p.guest && !people[i - 1]?.guest">
                <td class="divider" :colspan="dates.length + 2">Weitere Personen</td>
              </tr>

              <tr>
                <td class="name">
                  <router-link :to="{ name: 'member', params: { id: p.id } }">{{ p.name }}</router-link>
                </td>

                <td v-for="d in dates" :key="d.id" class="cell">
                  <v-checkbox-btn
                    :aria-label="`${p.name} war am ${format(parseISO(d.starts_at), 'd.M.')} da`"
                    color="success"
                    density="comfortable"
                    :disabled="!manager"
                    :model-value="marks.has(key(d.id, p.id))"
                    @update:model-value="set(d.id, p.id, !!$event)"
                  />
                </td>

                <td class="total">{{ attendedBy(p.id) }} von {{ dates.length }}</td>
              </tr>
            </template>

            <tr v-if="!loading && people.length === 0">
              <td class="text-medium-emphasis pa-4" :colspan="dates.length + 2">Die Gruppen dieser Reihe haben keine Mitglieder.</td>
            </tr>
          </tbody>
        </table>
      </div>

      <v-card-actions v-if="more">
        <v-btn prepend-icon="mdi-history" variant="text" @click="count += 12">Ältere Termine</v-btn>
      </v-card-actions>
    </v-card>
  </v-container>
</template>

<script lang="ts" setup>
  // Attendance over a whole series (e.g. the weekly Gruppenstunde): members of the series' groups as rows,
  // its dates as columns, one click per cell. Same access as the attendance card of a single event.
  import { endOfDay, format, parseISO } from 'date-fns'
  import { de } from 'date-fns/locale'
  import { computed, ref, watch } from 'vue'
  import { useRoute } from 'vue-router'
  import PageTitle from '@/components/PageTitle.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { withDescendants } from '@/utils/groups'

  interface Date_ { id: string, title: string, starts_at: string, groups: string[] }
  interface Person { id: string, name: string, guest: boolean }
  type Ref = { id: string, first_name: string, last_name: string }

  const route = useRoute()
  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notify = useNotify()
  const seriesId = computed(() => String(route.params.id))

  const loading = ref(true)
  const count = ref(12)
  const more = ref(false)
  const dates = ref<Date_[]>([])
  const people = ref<Person[]>([])
  const marks = ref(new Set<string>())
  const title = computed(() => dates.value.at(-1)?.title ?? '')

  const groupIds = computed(() => [...new Set(dates.value.flatMap(d => d.groups))])
  // ticking needs reading: attendance.read with registrations.write, or leading one of the groups
  const manager = computed(() => (session.can('registrations.write') && session.can('attendance.read')) || groupIds.value.some(g => session.ledGroups.has(g)))
  const reader = computed(() => manager.value || session.can('attendance.read'))
  const key = (event: string, person: string) => `${event}|${person}`
  const presentAt = (event: string) => people.value.filter(p => marks.value.has(key(event, p.id))).length
  const attendedBy = (person: string) => dates.value.filter(d => marks.value.has(key(d.id, person))).length

  async function load () {
    loading.value = true
    const { data, error } = await supabase.from('events')
      .select('id, title, starts_at, event_groups(group_id)')
      .eq('series_id', seriesId.value)
      .lte('starts_at', endOfDay(new Date()).toISOString())
      .order('starts_at', { ascending: false })
      .limit(count.value + 1)
    if (error) {
      loading.value = false
      notify.error(describeError(error))
      return
    }
    const rows = data as unknown as Array<{ id: string, title: string, starts_at: string, event_groups: Array<{ group_id: string }> }>
    more.value = rows.length > count.value
    dates.value = rows.slice(0, count.value).toReversed().map(e => ({ id: e.id, title: e.title, starts_at: e.starts_at, groups: e.event_groups.map(g => g.group_id) }))

    const ids = dates.value.map(d => d.id)
    const groups = withDescendants(organization.tree, groupIds.value)
    const [members, attendance] = await Promise.all([
      groups.length > 0 && reader.value
        ? supabase.from('group_memberships').select('person:persons(id, first_name, last_name)').in('group_id', groups)
        : Promise.resolve({ data: [], error: null }),
      ids.length > 0 && reader.value
        ? supabase.from('event_attendance').select('event_id, person_id, attended, person:persons(id, first_name, last_name)').in('event_id', ids)
        : Promise.resolve({ data: [], error: null }),
    ])
    loading.value = false
    const failed = members.error ?? attendance.error
    if (failed) {
      notify.error(describeError(failed))
      return
    }
    const byId = new Map<string, Person>()
    for (const m of members.data as unknown as Array<{ person: Ref | null }>) {
      if (m.person) {
        byId.set(m.person.id, { id: m.person.id, name: `${m.person.first_name} ${m.person.last_name}`, guest: false })
      }
    }
    const next = new Set<string>()
    for (const a of attendance.data as unknown as Array<{ event_id: string, person_id: string, attended: boolean, person: Ref | null }>) {
      if (!a.attended || !a.person) {
        continue
      }
      next.add(key(a.event_id, a.person_id))
      if (!byId.has(a.person_id)) {
        byId.set(a.person_id, { id: a.person_id, name: `${a.person.first_name} ${a.person.last_name}`, guest: true })
      }
    }
    marks.value = next
    people.value = [...byId.values()].toSorted((a, b) => Number(a.guest) - Number(b.guest) || a.name.localeCompare(b.name, 'de'))
  }

  async function set (event: string, person: string, attended: boolean) {
    const orgId = session.org!.id
    const { error } = attended
      ? await supabase.from('event_attendance').upsert({ organization_id: orgId, event_id: event, person_id: person, attended: true })
      : await supabase.from('event_attendance').delete().eq('event_id', event).eq('person_id', person)
    if (error) {
      notify.error(describeError(error))
      return
    }
    const next = new Set(marks.value)
    if (attended) {
      next.add(key(event, person))
    } else {
      next.delete(key(event, person))
    }
    marks.value = next
  }

  watch([seriesId, count], load, { immediate: true })
</script>

<style scoped>
.scroll {
  overflow-x: auto;
}
.grid {
  border-collapse: separate;
  border-spacing: 0;
  min-width: 100%;
}
.grid th, .grid td {
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), var(--v-border-opacity));
  padding: 4px 8px;
  text-align: center;
  white-space: nowrap;
}
.grid .name {
  background: rgb(var(--v-theme-surface));
  left: 0;
  max-width: 170px;
  overflow: hidden;
  position: sticky;
  text-align: start;
  text-overflow: ellipsis;
  z-index: 1;
}
.grid .total {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  font-size: 0.8125rem;
}
.grid .divider {
  background: rgba(var(--v-theme-on-surface), 0.05);
  font-size: 0.8125rem;
  text-align: start;
}
.grid a {
  color: inherit;
  text-decoration: none;
}
.grid .cell :deep(.v-selection-control) {
  justify-content: center;
}
</style>
