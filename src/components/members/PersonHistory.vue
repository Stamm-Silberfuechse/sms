<template>
  <v-card v-if="entries.length > 0" variant="flat">
    <v-card-item :title="title">
      <template v-if="entries.length > limit" #append>
        <v-btn
          aria-label="Ganzen Verlauf als Tabelle"
          icon="mdi-arrow-expand"
          size="small"
          title="Ganzen Verlauf als Tabelle"
          variant="text"
          @click="dialog = true"
        />
      </template>
    </v-card-item>

    <v-card-text class="pt-0">
      <v-timeline align="start" density="compact" side="end" truncate-line="both">
        <v-timeline-item
          v-for="e in shown"
          :key="e.key"
          :dot-color="e.color ?? 'grey'"
          :icon="e.halstuch ? undefined : e.icon"
          size="small"
        >
          <template v-if="e.halstuch" #icon>
            <AwardBadge :badge="e.halstuch.badge" :color="e.halstuch.color" :kind="e.halstuch.kind" :size="22" />
          </template>

          <div class="text-body-medium">
            <router-link v-if="e.to" class="text-primary text-decoration-none" :to="e.to">{{ e.title }}</router-link>
            <span v-else>{{ e.title }}</span>
          </div>

          <div class="text-body-small text-medium-emphasis">{{ formatDate(e.at) }}</div>
        </v-timeline-item>
      </v-timeline>

      <v-btn
        v-if="entries.length > limit"
        class="mt-1"
        size="small"
        variant="text"
        @click="dialog = true"
      >
        Alles anzeigen ({{ entries.length }})
      </v-btn>
    </v-card-text>

    <v-dialog v-model="dialog" :fullscreen="smAndDown" max-width="960" scrollable>
      <v-card>
        <v-card-item>
          <v-card-title>{{ title }}{{ personName ? ` von ${personName}` : '' }}</v-card-title>
          <v-card-subtitle>{{ entries.length }} Einträge</v-card-subtitle>

          <template #append>
            <v-btn aria-label="Schließen" icon="mdi-close" variant="text" @click="dialog = false" />
          </template>
        </v-card-item>

        <div class="d-flex flex-wrap align-center ga-3 px-4 pb-2">
          <SearchField
            v-model="search"
          />

          <v-chip-group v-model="kinds" column multiple selected-class="text-primary">
            <v-chip
              v-for="(k, key) in KINDS"
              v-show="present.has(key)"
              :key="key"
              filter
              :prepend-icon="k.icon"
              :value="key"
              variant="outlined"
            >{{ k.label }}</v-chip>
          </v-chip-group>
        </div>

        <v-card-text class="pa-0">
          <v-data-table
            density="comfortable"
            :headers="headers"
            :items="filtered"
            :items-per-page="50"
            no-data-text="Nichts gefunden"
            :sort-by="[{ key: 'at', order: 'desc' }]"
          >
            <template #[`item.at`]="{ item }">{{ formatDate(item.at) }}</template>

            <template #[`item.kind`]="{ item }">
              <v-chip :prepend-icon="KINDS[item.kind].icon" size="small" variant="tonal">{{ KINDS[item.kind].label }}</v-chip>
            </template>

            <template #[`item.title`]="{ item }">
              <router-link v-if="item.to" class="text-primary" :to="item.to" @click="dialog = false">{{ item.title }}</router-link>
              <span v-else>{{ item.title }}</span>
            </template>
          </v-data-table>
        </v-card-text>
      </v-card>
    </v-dialog>
  </v-card>
</template>

<script lang="ts" setup>
  import type { Event, EventAttendance, EventRegistration, PersonAward, PersonHistoryEntry, PersonHistoryKind, PersonStatus } from '@/types/db'
  // What happened with a person, latest first: groups and households joined and left, status and
  // login changes, events taken part in, Halstücher. Stays with the person when they move out of
  // the family.
  import type { RouteLocationRaw } from 'vue-router'
  import { computed, onMounted, ref } from 'vue'
  import { useDisplay } from 'vuetify'
  import AwardBadge from '@/components/awards/AwardBadge.vue'
  import SearchField from '@/components/ui/SearchField.vue'
  import { supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { STATUS_LABELS } from '@/types/db'
  import { formatDate } from '@/utils/format'

  const props = withDefaults(defineProps<{
    personId: string
    title?: string
    /** entries shown before "Alles anzeigen" */
    limit?: number
    personName?: string
  }>(), { title: 'Verlauf', limit: 6, personName: '' })

  type Kind = 'groups' | 'households' | 'events' | 'awards' | 'other'
  const KINDS: Record<Kind, { label: string, icon: string }> = {
    groups: { label: 'Gruppen', icon: 'mdi-account-group-outline' },
    households: { label: 'Haushalte', icon: 'mdi-home-outline' },
    events: { label: 'Termine', icon: 'mdi-calendar-outline' },
    awards: { label: 'Auszeichnungen', icon: 'mdi-medal-outline' },
    other: { label: 'Sonstiges', icon: 'mdi-dots-horizontal' },
  }
  // edits of the member (status, login, role in a household) are in the change history dialog, not here
  const EDITS = new Set<PersonHistoryKind>(['status', 'login_linked', 'login_unlinked', 'household_role'])
  const HISTORY_KIND: Partial<Record<PersonHistoryKind, Kind>> = {
    group_joined: 'groups', group_left: 'groups', group_function: 'groups',
    household_joined: 'households', household_left: 'households', independent: 'households',
  }

  interface Entry {
    key: string
    kind: Kind
    at: string
    title: string
    icon: string
    color?: string
    to?: RouteLocationRaw
    halstuch?: { color: string, badge: string, kind: 'halstuch' | 'nadel' }
  }

  const organization = useOrganizationStore()
  const ROLES: Record<string, string> = { guardian: 'erziehungsberechtigt', child: 'als Kind', adult: 'erwachsen' }
  const { smAndDown } = useDisplay()
  const dialog = ref(false)
  const search = ref('')
  const kinds = ref<Kind[]>([])
  const entries = ref<Entry[]>([])
  const shown = computed(() => entries.value.slice(0, props.limit))
  const present = computed(() => new Set(entries.value.map(e => e.kind)))
  const filtered = computed(() => {
    const q = search.value?.trim().toLowerCase() ?? ''
    return entries.value.filter(e => (kinds.value.length === 0 || kinds.value.includes(e.kind)) && (!q || e.title.toLowerCase().includes(q)))
  })
  const headers = [
    { title: 'Datum', key: 'at', sortable: true, width: 140 },
    { title: 'Art', key: 'kind', sortable: true, width: 150 },
    { title: 'Eintrag', key: 'title', sortable: true },
  ]

  const role = (r: string) => ROLES[r] ?? r
  const DESCRIBE: Record<PersonHistoryKind, (d: Record<string, any>) => Omit<Entry, 'key' | 'at' | 'kind'>> = {
    created: () => ({ title: 'In der Mitgliederverwaltung angelegt', icon: 'mdi-account-plus-outline' }),
    group_joined: d => ({ title: `${d.function === 'leader' ? 'Leitung in' : 'Eintritt in'} ${d.group}`, icon: 'mdi-account-group-outline', color: 'primary' }),
    group_left: d => ({ title: `${d.group} verlassen`, icon: 'mdi-account-group-outline' }),
    group_function: d => ({ title: d.to === 'leader' ? `${d.group}: jetzt Leitung` : `${d.group}: keine Leitung mehr`, icon: 'mdi-star-outline', color: 'primary' }),
    household_joined: d => ({ title: `Haushalt „${d.household}“ (${role(d.role)})`, icon: 'mdi-home-outline' }),
    household_left: d => ({ title: `Aus Haushalt „${d.household}“ ausgetragen`, icon: 'mdi-home-export-outline' }),
    household_role: d => ({ title: `„${d.household}“: jetzt ${role(d.to)}`, icon: 'mdi-home-edit-outline' }),
    status: d => ({ title: `Status: ${STATUS_LABELS[d.to as PersonStatus]?.label ?? d.to}`, icon: 'mdi-card-account-details-outline' }),
    login_linked: d => ({ title: `Eigener Login${d.email ? ` (${d.email})` : ''}`, icon: 'mdi-account-key-outline', color: 'success' }),
    login_unlinked: () => ({ title: 'Login gelöst', icon: 'mdi-account-off-outline' }),
    independent: () => ({ title: 'Eigener Haushalt (aus der Familie ausgezogen)', icon: 'mdi-home-heart', color: 'success' }),
  }

  type EventRef = Pick<Event, 'id' | 'title' | 'starts_at'> | null
  type Participation = Pick<EventRegistration, 'id' | 'status' | 'attended'> & { event: EventRef }
  type Attendance = Pick<EventAttendance, 'event_id' | 'attended'> & { event: EventRef }
  type Award = Pick<PersonAward, 'id' | 'stage' | 'awarded_on'> & { event: EventRef }
  type DescribedEntry = Omit<Entry, 'key' | 'at' | 'kind'>

  onMounted(async () => {
    const [history, registrations, attendance, awards] = await Promise.all([
      supabase.from('person_history').select('*').eq('person_id', props.personId).order('at', { ascending: false }).order('id', { ascending: false }).limit(500),
      supabase.from('event_registrations').select('id, status, attended, event:events(id, title, starts_at)').eq('person_id', props.personId).eq('status', 'registered'),
      supabase.from('event_attendance').select('event_id, attended, event:events(id, title, starts_at)').eq('person_id', props.personId).eq('attended', true),
      supabase.from('person_awards').select('id, stage, awarded_on, event:events(id, title, starts_at)').eq('person_id', props.personId),
    ])
    const now = new Date().toISOString()
    const attended: Entry[] = ((attendance.data ?? []) as unknown as Attendance[])
      .filter(a => a.event)
      .map(a => ({
        key: `a-${a.event_id}`,
        kind: 'events' as const,
        at: a.event!.starts_at,
        title: `Dabei: ${a.event!.title}`,
        icon: 'mdi-check-circle-outline',
        color: 'success',
        to: { name: 'event', params: { id: a.event!.id } },
      }))
    const halstuecher: Entry[] = ((awards.data ?? []) as unknown as Award[]).map(a => {
      const stage = organization.stageByKey.get(a.stage)
      const track = stage ? organization.trackByKey.get(stage.track) : undefined
      return {
        key: `w-${a.id}`,
        kind: 'awards' as const,
        at: a.awarded_on,
        title: `${stage?.name ?? a.stage}${track ? ` (${track.name})` : ''}${a.event ? ` · ${a.event.title}` : ''}`,
        icon: 'mdi-medal-outline',
        color: 'surface-light',
        halstuch: { color: track?.color ?? 'grey', badge: stage?.badge_color ?? 'grey', kind: track?.kind ?? 'halstuch' },
        to: a.event ? { name: 'event', params: { id: a.event.id } } : undefined,
      }
    })
    const events: Entry[] = ((registrations.data ?? []) as unknown as Participation[])
      .filter(r => r.event && r.event.starts_at <= now && r.attended !== false)
      .map(r => ({
        key: `r-${r.id}`,
        kind: 'events' as const,
        at: r.event!.starts_at,
        title: `${r.attended ? 'Dabei' : 'Angemeldet'}: ${r.event!.title}`,
        icon: 'mdi-tent',
        color: r.attended ? 'success' : undefined,
        to: { name: 'event', params: { id: r.event!.id } },
      }))
    const changes: Entry[] = ((history.data ?? []) as PersonHistoryEntry[])
      .filter(h => !EDITS.has(h.kind))
      .map(h => ({ key: `h-${h.id}`, at: h.at, kind: HISTORY_KIND[h.kind] ?? 'other', ...(DESCRIBE[h.kind](h.details) as DescribedEntry) }))
    entries.value = [...halstuecher, ...events, ...attended, ...changes].toSorted((a, b) => b.at.localeCompare(a.at))
  })
</script>
