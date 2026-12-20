<template>
  <v-container max-width="1400">
    <PageTitle title="Kalender">
      <EventEditDialog v-if="session.can('events.write')" @saved="openEvent">
        <template #activator="{ props }">
          <v-btn v-bind="props" color="primary" prepend-icon="mdi-calendar-plus">Neuer Termin</v-btn>
        </template>
      </EventEditDialog>
    </PageTitle>

    <v-card variant="flat">
      <div class="d-flex flex-wrap align-center ga-3 pa-4">
        <v-menu>
          <template #activator="{ props }">
            <v-btn
              v-bind="props"
              append-icon="mdi-menu-down"
              data-test="view-menu"
              :prepend-icon="current.icon"
              variant="outlined"
            >{{ current.title }}</v-btn>
          </template>

          <v-list density="compact" :selected="[view]">
            <v-list-item
              v-for="v in VIEWS"
              :key="v.value"
              :data-test="`view-${v.value}`"
              :prepend-icon="v.icon"
              :title="v.title"
              :value="v.value"
              @click="view = v.value"
            >
              <template #append>
                <kbd class="key-hint ml-6">{{ v.key }}</kbd>
              </template>
            </v-list-item>
          </v-list>
        </v-menu>

        <v-chip-group v-model="calendarFilter" column multiple selected-class="text-primary">
          <v-chip
            v-for="c in organization.calendars"
            :key="c.id"
            filter
            :value="c.id"
            variant="outlined"
          >{{ c.name }}</v-chip>
        </v-chip-group>

        <SearchField v-model="query" data-test="calendar-search" placeholder="Termine suchen" />

        <v-spacer />

        <div v-if="view !== 'list'" class="d-flex align-center">
          <v-btn data-test="today" variant="outlined" @click="anchor = new Date()">Heute</v-btn>

          <v-btn
            aria-label="Zurück"
            class="ml-1"
            icon="mdi-chevron-left"
            variant="text"
            @click="shift(-1)"
          />

          <v-btn aria-label="Weiter" icon="mdi-chevron-right" variant="text" @click="shift(1)" />
          <span class="text-title-large font-Quicksand ml-2" data-test="range-title">{{ rangeTitle }}</span>
        </div>

        <v-switch v-else v-model="showPast" hide-details label="Vergangene Termine" />
      </div>

      <div v-if="view === 'list' && !smAndDown" class="d-flex flex-wrap align-center ga-3 px-4 pb-4" data-test="list-filters">
        <GroupSelect
          v-model="groupFilter"
          clearable
          density="compact"
          hide-details
          label="Gruppe"
          style="max-width: 280px;"
          variant="outlined"
        />

        <FilterChips v-model="registrationFilter" :items="REGISTRATION_FILTERS" mandatory />

        <v-btn v-if="filtersActive" data-test="filters-reset" variant="text" @click="resetFilters">Zurücksetzen</v-btn>
      </div>

      <v-progress-linear v-if="loading" color="primary" indeterminate />

      <v-data-table
        v-if="view === 'list' && !smAndDown"
        data-test="event-table"
        density="comfortable"
        :headers="headers"
        hover
        :items="listed"
        :items-per-page="50"
        :loading="loading"
        loading-text="Lädt …"
        :no-data-text="emptyText"
        :row-props="{ class: 'clickable' }"
        :sort-by="[{ key: 'starts_at', order: showPast ? 'desc' : 'asc' }]"
        @click:row="(_: unknown, { item }: { item: Row }) => openEvent(item.id)"
      >
        <template #[`item.starts_at`]="{ item }">
          <span class="text-no-wrap">{{ formatRange(item) }}</span>
        </template>

        <template #[`item.title`]="{ item }">
          <router-link class="event-link" :to="{ name: 'event', params: { id: item.id } }">{{ item.title }}</router-link>

          <v-chip
            v-if="mineIds.has(item.id)"
            class="ml-2"
            color="success"
            data-test="registered-chip"
            size="x-small"
            variant="tonal"
          >angemeldet</v-chip>

          <v-chip
            v-if="liveIds.has(item.id) && isRunning(item)"
            class="ml-2"
            color="error"
            prepend-icon="mdi-broadcast"
            size="x-small"
            variant="tonal"
          >Live</v-chip>
        </template>

        <template #[`item.calendar_id`]="{ item }">
          <v-chip :color="eventColor(item)" size="small" variant="tonal">{{ calendarName(item) }}</v-chip>
        </template>

        <template #[`item.groups`]="{ item }">
          <div class="d-flex flex-wrap ga-1 py-1">
            <GroupChip v-for="g in item.groups" :key="g" :group-id="g" />
          </div>
        </template>

        <template #[`item.registration_slug`]="{ item }">
          <v-chip
            v-if="item.registration_slug"
            v-bind="registrationChip(item)"
            size="small"
            variant="tonal"
          />
        </template>
      </v-data-table>

      <template v-else-if="view === 'list'">
        <v-card-text v-if="!loading && listed.length === 0" class="text-medium-emphasis">
          {{ emptyText }}
        </v-card-text>

        <v-list v-else lines="two">
          <template v-for="block in byMonth" :key="block.title">
            <v-list-subheader class="font-weight-bold">{{ block.title }}</v-list-subheader>

            <v-list-item
              v-for="e in block.events"
              :key="e.id"
              :subtitle="[formatRange(e), e.location].filter(Boolean).join(' · ')"
              :title="e.title"
              :to="{ name: 'event', params: { id: e.id } }"
            >
              <template #prepend>
                <EventThumb :color="eventColor(e)" :path="e.cover_thumb_path">
                  <div class="text-center" style="line-height: 1;">
                    <div class="text-body-small">{{ format(parseISO(e.starts_at), 'MMM', { locale: de }) }}</div>
                    <div class="font-weight-bold">{{ format(parseISO(e.starts_at), 'd') }}</div>
                  </div>
                </EventThumb>
              </template>

              <template #append>
                <div class="d-flex flex-wrap align-center ga-1 justify-end" style="max-width: 320px;">
                  <v-chip
                    v-if="liveIds.has(e.id) && isRunning(e)"
                    color="error"
                    prepend-icon="mdi-broadcast"
                    size="small"
                    variant="tonal"
                  >
                    Live
                  </v-chip>

                  <v-chip
                    v-if="mineIds.has(e.id)"
                    color="success"
                    data-test="registered-chip"
                    prepend-icon="mdi-check-circle-outline"
                    size="small"
                    variant="tonal"
                  >angemeldet</v-chip>

                  <v-chip
                    v-if="e.registration_slug"
                    v-bind="registrationChip(e)"
                    size="small"
                    variant="tonal"
                  />

                  <GroupChip v-for="g in e.groups" :key="g" class="d-none d-sm-flex" :group-id="g" />
                </div>
              </template>
            </v-list-item>
          </template>
        </v-list>
      </template>

      <v-calendar
        v-else
        class="month-calendar"
        :end="view === '3day' ? format(addDays(anchor, 2), 'yyyy-MM-dd') : undefined"
        :event-color="entryColor"
        :event-height="22"
        :event-margin-bottom="4"
        event-name="name"
        :event-timed="entryTimed"
        :events="calendarEntries"
        :first-time="'06:00'"
        :interval-count="17"
        :interval-height="44"
        locale="de"
        :model-value="format(anchor, 'yyyy-MM-dd')"
        :start="view === '3day' ? format(anchor, 'yyyy-MM-dd') : undefined"
        :type="calendarType"
        :weekdays="[1, 2, 3, 4, 5, 6, 0]"
        @click:event="onCalendarClick"
      />
    </v-card>
  </v-container>
</template>

<script lang="ts" setup>
  import type { Event } from '@/types/db'
  import { addDays, addMonths, addWeeks, endOfMonth, format, getISOWeek, parseISO, startOfMonth, startOfWeek } from 'date-fns'
  import { de } from 'date-fns/locale'
  import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { useDisplay } from 'vuetify'
  import EventEditDialog from '@/components/calendar/EventEditDialog.vue'
  import EventThumb from '@/components/calendar/EventThumb.vue'
  import GroupChip from '@/components/groups/GroupChip.vue'
  import GroupSelect from '@/components/groups/GroupSelect.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import FilterChips from '@/components/ui/FilterChips.vue'
  import SearchField from '@/components/ui/SearchField.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { formatRange, lastDay } from '@/utils/events'
  import { isRunning } from '@/utils/feed'
  import { closedReason } from '@/utils/registrations'
  import { matchesQuery } from '@/utils/search'
  import { isTyping } from '@/utils/shortcuts'

  type Row = Event & { groups: string[] }
  interface CalendarEntry { id: string, name: string, start: Date, end: Date, timed: boolean, color: string }

  const VIEW_KEY = 'sms-calendar-view'
  const CALENDAR_COLORS = ['primary', 'blue-darken-2', 'green-darken-2', 'orange-darken-2', 'purple', 'teal']

  const session = useSessionStore()
  const organization = useOrganizationStore()
  const router = useRouter()
  const { smAndDown } = useDisplay()
  const notify = useNotify()

  type View = 'list' | 'day' | '3day' | 'week' | 'month'
  const VIEWS: Array<{ value: View, title: string, icon: string, key: string }> = [
    { value: 'list', title: 'Liste', icon: 'mdi-format-list-bulleted', key: 'L' },
    { value: 'day', title: 'Tag', icon: 'mdi-calendar-today-outline', key: 'T' },
    { value: '3day', title: '3 Tage', icon: 'mdi-calendar-range-outline', key: '3' },
    { value: 'week', title: 'Woche', icon: 'mdi-calendar-week-outline', key: 'W' },
    { value: 'month', title: 'Monat', icon: 'mdi-calendar-month-outline', key: 'M' },
  ]
  const stored = (() => {
    try {
      return localStorage.getItem(VIEW_KEY)
    } catch {
      return null
    }
  })()
  const view = ref<View>(VIEWS.some(v => v.value === stored) ? stored as View : 'list')
  const current = computed(() => VIEWS.find(v => v.value === view.value)!)
  const calendarType = computed(() => ({ 'day': 'day', '3day': 'custom-daily', 'week': 'week', 'month': 'month', 'list': 'month' } as const)[view.value])
  // a link from a group (?kalender=<id>) starts with that calendar
  const calendarFilter = ref<string[]>([String(useRoute().query.kalender ?? '')].filter(Boolean))
  const showPast = ref(false)
  // the day the calendar views are anchored at: the day itself, the week or month it lies in
  const anchor = ref(new Date())
  const events = ref<Row[]>([])
  /** registered participants per past event (only for those who organize) */
  const participants = ref<Record<string, number>>({})
  const loading = ref(false)
  // events whose live feed this login may read (nobody else sees the chip)
  const liveIds = ref(new Set<string>())
  supabase.rpc('my_feeds').then(({ data }) => {
    liveIds.value = new Set(((data ?? []) as Array<{ event_id: string }>).map(f => f.event_id))
  })

  watch(view, v => {
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {
      // not remembered
    }
  })

  const rangeTitle = computed(() => {
    const a = anchor.value
    if (view.value === 'month') {
      return format(a, 'MMMM yyyy', { locale: de })
    }
    if (view.value === 'day') {
      return format(a, 'EEEEEE, d. MMMM yyyy', { locale: de })
    }
    const first = view.value === 'week' ? weekStart(a) : a
    const last = addDays(first, view.value === 'week' ? 6 : 2)
    const sameMonth = first.getMonth() === last.getMonth()
    const range = sameMonth
      ? `${format(first, 'd.', { locale: de })} – ${format(last, 'd. MMMM yyyy', { locale: de })}`
      : `${format(first, 'd. MMM', { locale: de })} – ${format(last, 'd. MMM yyyy', { locale: de })}`
    return view.value === 'week' ? `KW ${getISOWeek(first)} · ${range}` : range
  })
  const query = ref('')
  const groupFilter = ref<string[]>([])
  const registrationFilter = ref<'all' | 'with' | 'without'>('all')
  const REGISTRATION_FILTERS = [
    { title: 'Alle', value: 'all' },
    { title: 'Mit Anmeldung', value: 'with' },
    { title: 'Ohne Anmeldung', value: 'without' },
  ]
  const headers = [
    { title: 'Wann', key: 'starts_at' },
    { title: 'Termin', key: 'title', minWidth: '300px' },
    { title: 'Ort', key: 'location' },
    { title: 'Kalender', key: 'calendar_id', sortable: false },
    { title: 'Gruppen', key: 'groups', sortable: false },
    { title: 'Anmeldung', key: 'registration_slug', sortable: false },
  ] as const
  const calendarName = (e: Event) => organization.calendars.find(c => c.id === e.calendar_id)?.name ?? ''
  const filtersActive = computed(() => groupFilter.value.length > 0 || registrationFilter.value !== 'all')
  function resetFilters () {
    groupFilter.value = []
    registrationFilter.value = 'all'
  }

  // the search and the calendar chips apply to every view
  const filtered = computed(() => events.value.filter(e =>
    (calendarFilter.value.length === 0 || (e.calendar_id && calendarFilter.value.includes(e.calendar_id)))
    && matchesQuery(query.value, [e.title, e.location, e.description, ...e.groups.map(g => organization.groupById.get(g)?.name)])))
  // the table's own filters: group and registration (a phone has the plain list without them)
  const listed = computed(() => {
    if (smAndDown.value) {
      return filtered.value
    }
    return filtered.value.filter(e =>
      (groupFilter.value.length === 0 || e.groups.some(g => groupFilter.value.includes(g)))
      && (registrationFilter.value === 'all' || (registrationFilter.value === 'with') === Boolean(e.registration_slug)))
  })
  const emptyText = computed(() => {
    if (query.value || filtersActive.value) {
      return 'Keine Termine passen zur Suche.'
    }
    return showPast.value ? 'Keine vergangenen Termine.' : 'Keine anstehenden Termine.'
  })
  const byMonth = computed(() => {
    const blocks: { title: string, events: Row[] }[] = []
    for (const e of listed.value) {
      const title = format(parseISO(e.starts_at), 'MMMM yyyy', { locale: de })
      if (blocks.at(-1)?.title !== title) {
        blocks.push({ title, events: [] })
      }
      blocks.at(-1)!.events.push(e)
    }
    return blocks
  })

  // events with registration: open, closed, or (past) how many took part
  function registrationChip (e: Row) {
    if (lastDay(e) < today()) {
      const n = participants.value[e.id]
      return { color: 'secondary', prependIcon: 'mdi-account-group-outline', text: n === undefined ? 'Teilnahme' : `${n} Teilnehmende` }
    }
    return closedReason(e)
      ? { color: undefined, prependIcon: 'mdi-account-multiple-plus-outline', text: 'Anmeldung zu' }
      : { color: 'primary', prependIcon: 'mdi-account-multiple-plus-outline', text: 'Anmeldung' }
  }

  async function loadParticipants () {
    const ids = events.value.filter(e => e.registration_slug && lastDay(e) < today()
      && (session.can('registrations.read') || e.groups.some(g => session.ledGroups.has(g)))).map(e => e.id)
    if (ids.length === 0) {
      participants.value = {}
      return
    }
    const { data } = await supabase.from('event_registrations').select('event_id').in('event_id', ids).eq('status', 'registered')
    const counts: Record<string, number> = Object.fromEntries(ids.map(id => [id, 0]))
    for (const r of data ?? []) {
      counts[r.event_id as string]! += 1
    }
    participants.value = counts
  }

  // events this login (or its household) is registered for: marked with a check
  const mineIds = ref(new Set<string>())
  async function loadMine () {
    const people = session.actors.map(p => p.id)
    const ids = events.value.filter(e => e.registration_slug || e.registration).map(e => e.id)
    if (people.length === 0 || ids.length === 0) {
      mineIds.value = new Set()
      return
    }
    const { data } = await supabase.from('event_registrations').select('event_id').in('event_id', ids).in('person_id', people).neq('status', 'cancelled')
    mineIds.value = new Set((data ?? []).map(r => r.event_id as string))
  }

  function eventColor (e: Event): string {
    const i = organization.calendars.findIndex(c => c.id === e.calendar_id)
    return i === -1 ? 'grey' : (organization.calendars[i]!.color ?? CALENDAR_COLORS[i % CALENDAR_COLORS.length]!)
  }

  const calendarEntries = computed<CalendarEntry[]>(() => filtered.value.map(e => ({
    id: e.id, name: mineIds.value.has(e.id) ? `✓ ${e.title}` : e.title, start: parseISO(e.starts_at), end: lastDay(e), timed: !e.all_day, color: eventColor(e),
  })))

  // VCalendar passes its entries as plain records
  const entryColor = (ce: Record<string, any>) => (ce as CalendarEntry).color
  const entryTimed = (ce: Record<string, any>) => (ce as CalendarEntry).timed
  function onCalendarClick (_: unknown, scope: { event: Record<string, any> }) {
    openEvent((scope.event as CalendarEntry).id)
  }

  const today = () => new Date(new Date().setHours(0, 0, 0, 0))

  const weekStart = (d: Date) => startOfWeek(d, { weekStartsOn: 1 })

  function shift (n: number) {
    const a = anchor.value
    anchor.value = ({
      day: () => addDays(a, n),
      ['3day']: () => addDays(a, 3 * n),
      week: () => addWeeks(a, n),
      month: () => addMonths(a, n),
      list: () => a,
    })[view.value]()
  }

  // the first and last day the view shows (with the neighbouring weeks of the month grid)
  function visibleRange (): [Date, Date] {
    const a = anchor.value
    switch (view.value) {
      case 'day': { return [a, a] }
      case '3day': { return [a, addDays(a, 2)] }
      case 'week': { return [weekStart(a), addDays(weekStart(a), 6)] }
      default: { return [startOfMonth(a), addDays(endOfMonth(a), 7)] }
    }
  }

  function openEvent (id: string) {
    router.push({ name: 'event', params: { id } })
  }

  // list: upcoming (or everything with "Vergangene"); month: the visible month plus overlap
  async function load () {
    loading.value = true
    let query = supabase.from('events')
      .select('id, organization_id, calendar_id, title, description, location, starts_at, ends_at, all_day, registration, registration_deadline, registration_slug, cover_thumb_path, event_groups(group_id)')
      .eq('organization_id', session.org!.id)
      .order('starts_at', { ascending: view.value !== 'list' || !showPast.value })
    if (view.value !== 'list') {
      // the grid may also show the neighbouring weeks; multi-day events may start earlier
      const [from, to] = visibleRange()
      query = query.lte('starts_at', addDays(to, 1).toISOString())
        .gte('starts_at', addDays(from, -45).toISOString())
    } else if (showPast.value) {
      // the past, latest first
      query = query.lt('starts_at', today().toISOString()).limit(500)
    } else {
      query = query.gte('starts_at', startOfMonth(new Date()).toISOString())
    }
    const { data, error } = await query
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    events.value = (data as Array<Event & { event_groups: { group_id: string }[] }>)
      .map(({ event_groups, ...e }) => ({ ...e, groups: event_groups.map(g => g.group_id) }))
      // in the list, an event that already started but isn't over yet still counts as upcoming
      .filter(e => view.value !== 'list' || (showPast.value ? lastDay(e) < today() : lastDay(e) >= today()))
    if (view.value === 'list' && showPast.value) {
      await loadParticipants()
    }
    await loadMine()
  }

  // keys like Google Calendar: L list, T day, 3, W week, M month, "." today, arrows move
  let lastG = 0
  function onKey (e: KeyboardEvent) {
    // "g m" etc. are the app's navigation shortcuts: the second key is not ours
    if (e.key === 'g') {
      lastG = Date.now()
    }
    if (Date.now() - lastG < 1600 && e.key !== 'g') {
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || document.querySelector('.v-overlay--active')) {
      return
    }
    const hit = VIEWS.find(v => v.key.toLowerCase() === e.key.toLowerCase())
    if (hit) {
      view.value = hit.value
    } else if (view.value !== 'list' && e.key === '.') {
      anchor.value = new Date()
    } else if (view.value !== 'list' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      shift(e.key === 'ArrowLeft' ? -1 : 1)
    }
  }
  onMounted(() => window.addEventListener('keydown', onKey))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

  watch([view, showPast, anchor], load, { immediate: true })
</script>

<style>
/* room below each day's number and between and below the events */
.month-calendar .v-calendar-weekly__day {
  min-height: 112px;
  padding: 0 4px 12px;
}

.month-calendar .v-calendar-weekly__day-label {
  margin: 8px 0 10px;
}

.month-calendar .v-event {
  line-height: 22px;
  padding: 0 4px;
}

@media (max-width: 599px) {
  .month-calendar .v-calendar-weekly__day {
    min-height: 88px;
    padding: 0 2px 8px;
  }
}
</style>

<style scoped>
/* the event's name in the table: text colour, no underline; the primary colour only on hover and focus */
.event-link {
  color: rgb(var(--v-theme-on-surface));
  font-weight: 500;
  text-decoration: none;
}

.event-link:hover,
.event-link:focus-visible {
  color: rgb(var(--v-theme-primary));
  text-decoration: underline;
}
</style>
