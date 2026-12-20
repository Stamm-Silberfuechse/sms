<template>
  <v-container max-width="1400">
    <div class="text-center mt-2 mb-5 mt-sm-4 mb-sm-7">
      <div class="welcome text-medium-emphasis">Willkommen beim</div>

      <h1 :class="[smAndDown ? 'text-headline-large' : 'text-display-medium', 'font-weight-bold font-Quicksand welcome-title']">
        {{ session.org?.settings.app_title ?? session.org?.name }}
      </h1>
    </div>

    <Announcements />

    <HomeFab />

    <div class="tile-grid mb-4">
      <MainCard
        v-for="tile in tiles"
        :key="tile.title"
        :icon="tile.icon"
        :title="tile.title"
        :to="tile.to"
      />
    </div>

    <v-progress-linear v-if="!loaded" color="primary" data-test="home-loading" indeterminate />

    <MasonryGrid v-else>
      <v-card v-if="today.length > 0" key="today" data-test="home-attendance" variant="flat">
        <v-card-item>
          <template #prepend>
            <v-icon color="primary" icon="mdi-account-check-outline" />
          </template>

          <v-card-title>Heute: Anwesenheit eintragen</v-card-title>
        </v-card-item>

        <v-list lines="two">
          <v-list-item
            v-for="e in today"
            :key="e.id"
            :subtitle="formatRange(e)"
            :title="e.title"
            :to="{ name: 'event', params: { id: e.id } }"
          />
        </v-list>
      </v-card>

      <v-card v-if="live.length > 0" key="live" data-test="home-live" variant="flat">
        <v-card-item>
          <template #prepend>
            <v-icon color="error" icon="mdi-broadcast" />
          </template>

          <v-card-title>Live</v-card-title>
        </v-card-item>

        <v-list lines="two">
          <v-list-item
            v-for="f in live"
            :key="f.event_id"
            :subtitle="f.latest ? `${f.latest.line} · ${formatDistanceToNow(parseISO(f.latest.at), { addSuffix: true, locale: de })}` : 'Noch keine Beiträge'"
            :title="f.title"
            :to="{ name: 'event-feed', params: { id: f.event_id } }"
          />
        </v-list>
      </v-card>

      <v-card
        v-if="mine.length > 0"
        key="mine"
        data-test="home-mine"
        title="Meine Anmeldungen"
        variant="flat"
      >
        <v-list lines="two">
          <v-list-item
            v-for="m in mine"
            :key="m.event.id"
            :subtitle="formatRange(m.event)"
            :title="m.event.title"
            :to="{ name: 'event', params: { id: m.event.id } }"
          >
            <template #prepend>
              <EventThumb v-if="m.event.cover_thumb_path" class="mr-2" :path="m.event.cover_thumb_path" :size="48" />

              <v-icon v-else class="mr-1" color="success" icon="mdi-check-circle-outline" />
            </template>

            <v-list-item-subtitle class="text-success">
              angemeldet{{ session.hasOthers ? `: ${m.names.join(', ')}` : '' }}
            </v-list-item-subtitle>
          </v-list-item>
        </v-list>
      </v-card>

      <v-card v-if="openRegistrations.length > 0" key="open" title="Offene Anmeldungen" variant="flat">
        <v-list lines="two">
          <v-list-item
            v-for="e in openRegistrations"
            :key="e.id"
            :to="{ name: 'event', params: { id: e.id } }"
          >
            <template #prepend>
              <EventThumb v-if="e.cover_thumb_path" class="mr-2" :path="e.cover_thumb_path" :size="48" />

              <v-icon v-else class="mr-1" color="primary" icon="mdi-account-multiple-plus-outline" />
            </template>

            <v-list-item-title>{{ e.title }}</v-list-item-title>

            <v-list-item-subtitle>
              {{ formatDateTime(e.starts_at, e.all_day) }}{{ e.registration_state === 'open' ? ' · Anmeldung offen' : e.registration_deadline ? ` · Anmeldung bis ${formatDateTime(e.registration_deadline, true)}` : '' }}
            </v-list-item-subtitle>

            <template #append>
              <v-btn
                color="primary"
                size="small"
                :to="{ name: 'public-registration', params: { slug: e.registration_slug } }"
                variant="tonal"
                @click.stop
              >
                Anmelden
              </v-btn>
            </template>
          </v-list-item>
        </v-list>
      </v-card>

      <v-card v-if="family.length > 1" key="family" title="Meine Familie" variant="flat">
        <v-list>
          <v-list-item
            v-for="p in family"
            :key="p.id"
            :subtitle="p.self ? 'Du' : undefined"
            :title="`${p.first_name} ${p.last_name}`"
            :to="{ name: 'member', params: { id: p.id } }"
          >
            <template #prepend>
              <PersonAvatar class="mr-3" :first-name="p.first_name" :last-name="p.last_name" :photo-path="p.photo_path" />
            </template>

            <template #append>
              <v-icon icon="mdi-chevron-right" />
            </template>
          </v-list-item>
        </v-list>
      </v-card>

      <v-card key="events" title="Anstehende Termine" variant="flat">
        <v-card-text v-if="loadingEvents">
          <v-skeleton-loader type="list-item-two-line@3" />
        </v-card-text>

        <v-card-text v-else-if="events.length === 0" class="text-medium-emphasis">
          Keine Termine in nächster Zeit.
        </v-card-text>

        <v-list v-else lines="two">
          <v-list-item
            v-for="e in events"
            :key="e.id"
            :subtitle="formatRange(e)"
            :title="e.title"
            :to="{ name: 'event', params: { id: e.id } }"
          >
            <template #prepend>
              <EventThumb v-if="e.cover_thumb_path" class="mr-2" :path="e.cover_thumb_path" :size="48" />

              <v-icon v-else class="mr-1" color="primary" :icon="e.all_day ? 'mdi-tent' : 'mdi-calendar-outline'" />
            </template>
          </v-list-item>
        </v-list>
      </v-card>

      <PortalLinks key="links" :links="portalLinks" />
    </MasonryGrid>
  </v-container>
</template>

<script lang="ts" setup>
  import type { Event, PortalLink } from '@/types/db'
  import { endOfDay, formatDistanceToNow, parseISO, startOfDay } from 'date-fns'
  import { de } from 'date-fns/locale'
  import { computed, onMounted, ref } from 'vue'
  import { useDisplay } from 'vuetify'
  import EventThumb from '@/components/calendar/EventThumb.vue'
  import Announcements from '@/components/home/Announcements.vue'
  import HomeFab from '@/components/home/HomeFab.vue'
  import PortalLinks from '@/components/home/PortalLinks.vue'
  import MainCard from '@/components/MainCard.vue'
  import MasonryGrid from '@/components/MasonryGrid.vue'
  import PersonAvatar from '@/components/members/PersonAvatar.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { formatRange } from '@/utils/events'
  import { isRecent } from '@/utils/feed'
  import { formatDateTime } from '@/utils/format'
  import { type MyRegistration, type MyRegistrationRow, myRegistrations } from '@/utils/registrations'

  const session = useSessionStore()
  const notify = useNotify()
  const { smAndDown } = useDisplay()
  const events = ref<Event[]>([])
  const openRegistrations = ref<Event[]>([])
  const familyRegistrations = ref<{ event_id: string, person_id: string }[]>([])
  const loadingEvents = ref(true)
  const live = ref<Array<{ event_id: string, title: string, latest: { line: string, at: string } | null }>>([])

  // running (or just ended) events whose feed this login may read, with the newest post
  async function loadLive () {
    const { data } = await supabase.rpc('my_feeds')
    const feeds = ((data ?? []) as Array<{ event_id: string, title: string, starts_at: string, ends_at: string | null }>).filter(f => isRecent(f))
    live.value = await Promise.all(feeds.map(async f => {
      const { data: latest } = await supabase.from('event_posts').select('body, created_at').eq('event_id', f.event_id).order('created_at', { ascending: false }).limit(1)
      const post = latest?.[0]
      return { event_id: f.event_id, title: f.title, latest: post ? { line: post.body.trim().split('\n', 1)[0]!.slice(0, 80) || 'Neue Fotos', at: post.created_at } : null }
    }))
  }

  const family = computed(() => session.actors)

  // the upcoming events this login (or its household) is registered for
  const mine = ref<MyRegistration[]>([])
  async function loadMine () {
    const ids = session.actors.map(p => p.id)
    if (ids.length === 0) {
      return
    }
    const { data } = await supabase.from('event_registrations')
      .select('event_id, person_id, status, events!inner(id, title, starts_at, ends_at, all_day, cover_thumb_path)')
      .in('person_id', ids)
      .neq('status', 'cancelled')
      .gte('events.starts_at', startOfDay(new Date()).toISOString())
    mine.value = myRegistrations((data ?? []) as unknown as MyRegistrationRow[], session.actors)
  }

  // registration switched on, deadline (or start) still ahead
  async function loadRegistrations () {
    const now = new Date().toISOString()
    const { data } = await supabase.from('events')
      .select('id, organization_id, calendar_id, title, description, location, starts_at, ends_at, all_day, registration, registration_deadline, registration_state, registration_slug, cover_thumb_path')
      .eq('organization_id', session.org!.id)
      .eq('registration', true)
      .gt('starts_at', now)
      .neq('registration_state', 'closed')
      .or(`registration_state.eq.open,registration_deadline.is.null,registration_deadline.gt.${now}`)
      .order('starts_at')
      .limit(30)
    const events = (data ?? []) as Event[]
    const ids = session.actors.map(p => p.id)
    if (events.length > 0 && ids.length > 0) {
      const regs = await supabase.from('event_registrations').select('event_id, person_id').in('event_id', events.map(e => e.id)).in('person_id', ids).neq('status', 'cancelled')
      familyRegistrations.value = (regs.data ?? []) as { event_id: string, person_id: string }[]
    }
    // whoever of the family is registered already finds the event under "Meine Anmeldungen"
    openRegistrations.value = events.filter(e => !familyRegistrations.value.some(r => r.event_id === e.id)).slice(0, 6)
  }

  const tiles = computed(() => [
    { title: 'Mitglieder', icon: 'mdi-account-multiple-outline', to: { name: 'members' }, show: session.can('persons.read') || session.isLeader },
    { title: 'Mails', icon: 'mdi-email-outline', to: { name: 'mails' }, show: session.can('mails.read') },
    { title: 'Kalender', icon: 'mdi-calendar-outline', to: { name: 'calendar' }, show: true },
    { title: 'Fundsachen', icon: 'mdi-tag-multiple-outline', to: { name: 'fundsachen' }, show: true },
    { title: 'Chronik', icon: 'mdi-book-open-page-variant-outline', to: { name: 'galleries' }, show: true },
    { title: 'Gruppen', icon: 'mdi-account-group-outline', to: { name: 'groups' }, show: true },
    { title: 'Mein Verlauf', icon: 'mdi-timeline-text-outline', to: { name: 'history' }, show: session.persons.length > 0 },
  ].filter(t => t.show))

  // today's events of groups this login leads (no registration): attendance is ticked right during the meeting
  const today = ref<Event[]>([])
  async function loadToday () {
    const led = [...session.ledGroups]
    if (led.length === 0) {
      return
    }
    const { data } = await supabase.from('events')
      .select('id, organization_id, calendar_id, title, description, location, starts_at, ends_at, all_day, event_groups!inner(group_id)')
      .eq('organization_id', session.org!.id)
      .eq('registration', false)
      .gte('starts_at', startOfDay(new Date()).toISOString())
      .lte('starts_at', endOfDay(new Date()).toISOString())
      .in('event_groups.group_id', led)
      .order('starts_at')
    today.value = (data ?? []) as unknown as Event[]
  }

  // the cards appear together, once everything is loaded: no card pushes the others around afterwards
  const loaded = ref(false)

  const portalLinks = ref<PortalLink[]>([])
  async function loadLinks () {
    const { data, error } = await supabase.from('portal_links')
      .select('id, title, url')
      .eq('organization_id', session.org!.id)
      .order('sort')
      .order('title')
    if (error) {
      notify.error(describeError(error))
      return
    }
    portalLinks.value = data as PortalLink[]
  }

  async function loadUpcoming () {
    const { data, error } = await supabase.from('events')
      .select('id, organization_id, calendar_id, title, description, location, starts_at, ends_at, all_day, cover_thumb_path')
      .eq('organization_id', session.org!.id)
      .gte('starts_at', new Date().toISOString())
      .order('starts_at')
      .limit(5)
    if (error) {
      notify.error(describeError(error))
      return
    }
    events.value = data as Event[]
  }

  onMounted(async () => {
    await Promise.allSettled([loadToday(), loadRegistrations(), loadMine(), loadLive(), loadUpcoming(), loadLinks()])
    loadingEvents.value = false
    loaded.value = true
  })
</script>

<style scoped>
/* the tiles: two columns on a phone, three from md, four from lg; the same gap in both directions */
.tile-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 16px;
}

@media (min-width: 960px) {
  .tile-grid {
    grid-template-columns: repeat(3, 1fr);
  }
}

@media (min-width: 1280px) {
  .tile-grid {
    grid-template-columns: repeat(4, 1fr);
  }
}

/* a small line right above the title, not a paragraph of its own */
.welcome {
  font-size: 0.8125rem;
  font-weight: 500;
  letter-spacing: 0.08em;
  line-height: 1;
  text-transform: uppercase;
}

.welcome-title {
  line-height: 1.1;
  margin-top: 2px;
}
</style>
