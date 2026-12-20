<template>
  <v-container max-width="1400">
    <PageTitle back :title="event?.title ?? 'Termin'">
      <ChangeHistoryDialog v-if="event && session.can('events.write')" :subject-id="event.id" subject-type="event" :title="event.title">
        <template #activator="{ props }">
          <v-btn v-bind="props" icon="mdi-history" title="Änderungen" variant="text" />
        </template>
      </ChangeHistoryDialog>

      <v-btn
        v-if="event && isPast && !event.report_html && canWriteReport"
        prepend-icon="mdi-text-box-edit-outline"
        variant="text"
        @click="report?.open()"
      >Fahrtenbericht schreiben</v-btn>

      <template v-if="event && session.can('events.write')">
        <EventEditDialog :event="event" @saved="load">
          <template #activator="{ props }">
            <v-btn v-bind="props" color="primary" prepend-icon="mdi-pencil-outline" variant="flat">Bearbeiten</v-btn>
          </template>
        </EventEditDialog>

        <v-menu v-if="event.series_id">
          <template #activator="{ props }">
            <v-btn v-bind="props" append-icon="mdi-chevron-down" prepend-icon="mdi-delete-outline" variant="text">Löschen</v-btn>
          </template>

          <v-list density="compact">
            <v-list-item title="Nur diesen Termin" @click="remove('one')" />
            <v-list-item title="Diesen und alle folgenden" @click="remove('following')" />
          </v-list>
        </v-menu>

        <v-btn v-else prepend-icon="mdi-delete-outline" variant="text" @click="remove('one')">Löschen</v-btn>
      </template>
    </PageTitle>

    <div v-if="loading" class="d-flex justify-center pt-8">
      <v-progress-linear
        color="primary"
        height="6"
        indeterminate
        rounded
        style="max-width: 200px;"
      />
    </div>

    <v-card v-else-if="!event" class="pa-6 text-center text-medium-emphasis" variant="flat">
      Diesen Termin gibt es nicht (mehr).
    </v-card>

    <template v-else>
      <EventCoverBanner :focus="event.cover_focus_y" :path="event.cover_path">
        <EventCoverDialog v-if="session.can('events.write')" :event="event" @changed="load">
          <template #activator="{ props }">
            <button
              v-if="!event.cover_path"
              v-bind="props"
              class="cover-add text-medium-emphasis"
              type="button"
            >
              <v-icon icon="mdi-image-plus-outline" size="24" />
              <span class="text-title-small">Titelbild hinzufügen</span>
            </button>

            <v-btn
              v-else
              v-bind="props"
              color="surface"
              prepend-icon="mdi-image-edit-outline"
              size="small"
              variant="flat"
            >
              Ändern
            </v-btn>
          </template>
        </EventCoverDialog>
      </EventCoverBanner>

      <v-card variant="flat">
        <v-card-text class="d-flex flex-column ga-3 text-body-large">
          <div class="d-flex ga-3">
            <v-icon color="primary" icon="mdi-calendar-outline" />
            <span>{{ formatRange(event) }}</span>
          </div>

          <div v-if="event.location" class="d-flex ga-3">
            <v-icon color="primary" icon="mdi-map-marker-outline" />

            <div class="flex-grow-1">
              <div>{{ event.location }}</div>

              <div v-if="point" class="d-flex flex-wrap ga-1 mt-1 ml-n2">
                <RouteButton :label="event.location" :point="point" />

                <v-btn
                  :href="osmLink(point)"
                  prepend-icon="mdi-open-in-new"
                  size="small"
                  target="_blank"
                  variant="text"
                >Karte öffnen</v-btn>
              </div>
            </div>
          </div>

          <PlaceMap v-if="point" :markers="[{ ...point, label: event.location }]" />

          <div v-if="event.series_id" class="d-flex ga-3">
            <v-icon color="primary" icon="mdi-repeat" />
            <span>Teil einer Terminserie</span>
          </div>

          <div v-if="calendar" class="d-flex ga-3">
            <v-icon color="primary" icon="mdi-calendar-blank-multiple" />
            <span>{{ calendar.name }}</span>
          </div>

          <div v-if="event.awards_enabled && organization.awards.length > 0" class="d-flex ga-3">
            <v-icon color="primary" icon="mdi-medal-outline" />
            <span>Verleihung von Auszeichnungen</span>
          </div>

          <div v-if="event.groups.length > 0" class="d-flex flex-wrap align-center ga-2">
            <v-icon class="mr-1" color="primary" icon="mdi-account-group-outline" />
            <GroupChip v-for="g in event.groups" :key="g" :group-id="g" />
          </div>

          <p v-if="event.description" class="mt-2" style="white-space: pre-line;">{{ plainText(event.description) }}</p>
        </v-card-text>

        <template v-if="event.attachments?.length">
          <v-divider />

          <v-list>
            <v-list-subheader>Anhänge</v-list-subheader>

            <v-list-item
              v-for="a in event.attachments"
              :key="a.path"
              :href="urls[a.path]"
              prepend-icon="mdi-paperclip"
              :subtitle="formatSize(a.size)"
              target="_blank"
              :title="a.name"
            />
          </v-list>
        </template>
      </v-card>
    </template>

    <OfflineBundleCard v-if="event" :key="`o-${event.id}`" class="mt-4" :event="event" />
    <EventIncidents v-if="event" :key="`i-${event.id}`" class="mt-4" :event="event" />
    <EventHealthAccess v-if="event" :key="`h-${event.id}`" class="mt-4" :event="event" />

    <EventLiveCard v-if="event && running" :key="`live-${event.id}-${event.feed_enabled}`" class="mt-4" :event="event" />

    <EventReport
      v-if="event"
      ref="report"
      :can-write="canWriteReport"
      class="mt-4"
      :event="event"
      @saved="load"
    />

    <EventPhotos v-if="event && isPast" :key="event.id" class="mt-4" :event="event" />

    <EventLiveCard v-if="event && !running" :key="`live2-${event.id}-${event.feed_enabled}`" class="mt-4" :event="event" />

    <EventRegistrations
      v-if="event?.registration_slug"
      :key="`r-${event.id}`"
      class="mt-4"
      :event="event"
      @changed="load"
    />

    <EventAttendance v-if="event && startedToday && !event.registration_slug" :key="`a-${event.id}`" class="mt-4" :event="event" />
    <EventAwards v-if="event && startedToday && event.awards_enabled" :key="`w-${event.id}`" class="mt-4" :event="event" />
  </v-container>
</template>

<script lang="ts" setup>
  import type { Event } from '@/types/db'
  import { endOfDay } from 'date-fns'
  import { computed, defineAsyncComponent, onMounted, ref } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import EventAwards from '@/components/awards/EventAwards.vue'
  import EventAttendance from '@/components/calendar/EventAttendance.vue'
  import EventCoverBanner from '@/components/calendar/EventCoverBanner.vue'
  import EventCoverDialog from '@/components/calendar/EventCoverDialog.vue'
  import EventEditDialog from '@/components/calendar/EventEditDialog.vue'
  import EventHealthAccess from '@/components/calendar/EventHealthAccess.vue'
  import EventRegistrations from '@/components/calendar/EventRegistrations.vue'
  import EventReport from '@/components/calendar/EventReport.vue'
  import ChangeHistoryDialog from '@/components/ChangeHistoryDialog.vue'
  import EventLiveCard from '@/components/feed/EventLiveCard.vue'
  import EventPhotos from '@/components/gallery/EventPhotos.vue'
  import GroupChip from '@/components/groups/GroupChip.vue'
  import RouteButton from '@/components/map/RouteButton.vue'
  import EventIncidents from '@/components/offline/EventIncidents.vue'
  import OfflineBundleCard from '@/components/offline/OfflineBundleCard.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { formatRange } from '@/utils/events'
  import { isRunning } from '@/utils/feed'
  import { plainText } from '@/utils/format'
  import { osmLink } from '@/utils/geo'
  import { formatSize, signedUrls } from '@/utils/storage'

  const PlaceMap = defineAsyncComponent(() => import('@/components/map/PlaceMap.vue'))

  const route = useRoute()
  const router = useRouter()
  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notify = useNotify()

  const event = ref<(Event & { groups: string[] }) | null>(null)
  const loading = ref(true)
  const urls = ref<Record<string, string>>({})
  const point = computed(() => typeof event.value?.location_lat === 'number' && typeof event.value.location_lon === 'number'
    ? { lat: event.value.location_lat, lon: event.value.location_lon }
    : null)
  const report = ref<{ open: () => void } | null>(null)
  const canWriteReport = computed(() => session.can('events.write') || !!event.value?.groups.some(g => session.ledGroups.has(g)))
  const running = computed(() => !!event.value && isRunning(event.value))
  const calendar = computed(() => organization.calendars.find(c => c.id === event.value?.calendar_id))
  // photos can be added once the event has started
  // attendance can be ticked from the day of the event on (during the Gruppenstunde)
  const startedToday = computed(() => !!event.value && new Date(event.value.starts_at) <= endOfDay(new Date()))
  const isPast = computed(() => !!event.value && new Date(event.value.starts_at) <= new Date())

  async function load () {
    const { data, error } = await supabase.from('events')
      .select('*, event_groups(group_id)')
      .eq('id', route.params.id as string)
      .maybeSingle()
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    if (!data) {
      event.value = null
      return
    }
    const { event_groups, ...rest } = data as Event & { event_groups: { group_id: string }[] }
    event.value = { ...rest, groups: event_groups.map(g => g.group_id) }
    const paths = (event.value.attachments ?? []).map(a => a.path)
    urls.value = paths.length > 0 ? await signedUrls('events', paths) : {}
  }

  async function remove (scope: 'one' | 'following') {
    const e = event.value!
    const following = scope === 'following' && e.series_id
    if (!(await confirm({
      title: following ? `„${e.title}“ ab diesem Termin löschen` : `Termin „${e.title}“ löschen`,
      text: following ? 'Dieser und alle folgenden Termine der Serie werden gelöscht.' : undefined,
    }))) {
      return
    }
    const query = following
      ? supabase.from('events').delete().eq('series_id', e.series_id!).gte('starts_at', e.starts_at).select('attachments')
      : supabase.from('events').delete().eq('id', e.id).select('attachments')
    const { data, error } = await query
    if (error) {
      notify.error(describeError(error))
      return
    }
    // files shared with dates that still exist (same series) stay
    const paths = [...new Set((data as Pick<Event, 'attachments'>[]).flatMap(r => (r.attachments ?? []).map(a => a.path)))]
    for (const path of paths) {
      const { count } = await supabase.from('events').select('id', { count: 'exact', head: true }).contains('attachments', JSON.stringify([{ path }]))
      if (!count) {
        await supabase.storage.from('events').remove([path])
      }
    }
    notify.success(following ? `${data.length} Termine gelöscht` : 'Termin gelöscht')
    router.push({ name: 'calendar' })
  }

  onMounted(load)
</script>

<style scoped>
.cover-add {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  height: 52px;
  border: 2px dashed rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 12px;
  cursor: pointer;
}
.cover-add:hover { border-color: rgb(var(--v-theme-primary)); color: rgb(var(--v-theme-primary)); }
</style>
