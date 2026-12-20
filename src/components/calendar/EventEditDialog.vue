<template>
  <FormDialog
    v-model="open"
    :max-width="640"
    :on-submit="save"
    :submit-text="event ? 'Speichern' : 'Anlegen'"
    :title="event ? 'Termin bearbeiten' : 'Neuer Termin'"
    @open="reset"
  >
    <template #activator="{ props: activator }">
      <slot name="activator" :props="activator" />
    </template>

    <div class="form-grid">
      <v-alert
        v-if="event?.series_id"
        class="full"
        density="compact"
        type="info"
        variant="tonal"
      >
        Dieser Termin gehört zu einer Serie.
        <v-radio-group
          v-model="scope"
          class="mt-2"
          density="compact"
          hide-details
          inline
        >
          <v-radio label="Nur diesen Termin" value="one" />
          <v-radio label="Diesen und alle folgenden" value="following" />
        </v-radio-group>
      </v-alert>

      <v-text-field
        v-model="draft.title"
        :autofocus="autofocus"
        class="full"
        label="Titel"
        :rules="[required]"
      />

      <v-select
        v-model="draft.calendar_id"
        clearable
        item-title="name"
        item-value="id"
        :items="organization.calendars"
        label="Kalender"
        @update:model-value="suggestGroups"
      />

      <v-select
        v-if="scope === 'one' && repeat === 'none'"
        v-model="draft.chronik"
        item-title="title"
        item-value="value"
        :items="chronikOptions"
        label="In der Chronik"
      />

      <v-switch
        v-if="scope === 'one' && repeat === 'none'"
        v-model="draft.feed"
        class="full"
        hint="Während der Fahrt kurze Beiträge mit Fotos posten; die Teilnehmenden und ihre Familien sehen sie in der App und bekommen eine Benachrichtigung. Nur Administration, Stammesführung und Führungsrunde schreiben."
        label="Live-Feed für Eltern und Mitglieder"
        persistent-hint
      />

      <v-switch
        v-if="organization.awards.length > 0"
        v-model="draft.awards"
        class="full"
        hint="Dann gibt es beim Termin die Karte „Auszeichnungen“, und er steht bei Verleihungen zur Auswahl."
        label="Auszeichnungen werden bei diesem Termin verliehen"
        persistent-hint
      />

      <v-switch v-model="draft.all_day" class="align-self-center" label="Ganztägig" />

      <v-date-input v-model="draft.startDate" :disabled="scope === 'following'" label="Beginn" :rules="[requiredDate]" />
      <v-text-field v-if="!draft.all_day" v-model="draft.startTime" label="Uhrzeit Beginn" type="time" />

      <v-date-input
        v-model="draft.endDate"
        :class="{ 'full-sm': draft.all_day }"
        clearable
        :disabled="scope === 'following'"
        :label="draft.all_day ? 'Ende (letzter Tag)' : 'Ende'"
      />

      <v-text-field v-if="!draft.all_day" v-model="draft.endTime" label="Uhrzeit Ende" type="time" />
      <div v-if="rangeError" class="full text-error text-body-small">{{ rangeError }}</div>

      <div v-if="scope === 'following'" class="full text-medium-emphasis text-body-small">
        Bei „alle folgenden“ bleiben die Tage der Termine gleich; Uhrzeit, Titel, Ort, Beschreibung und Gruppen werden übernommen.
      </div>

      <template v-if="!event">
        <v-select v-model="repeat" :items="repeatItems" label="Wiederholen" prepend-inner-icon="mdi-repeat" />

        <v-date-input
          v-if="repeat !== 'none'"
          v-model="repeatUntil"
          label="Bis einschließlich"
          :min="draft.startDate ?? undefined"
          :rules="[requiredDate]"
        />

        <div v-if="repeat !== 'none' && dates.length > 0" class="full text-medium-emphasis text-body-small">
          {{ dates.length }} Termine, {{ formatShort(dates[0]!) }} bis {{ formatShort(dates.at(-1)!) }}
          <span v-if="dates.length >= MAX_OCCURRENCES">(höchstens {{ MAX_OCCURRENCES }})</span>
        </div>
      </template>

      <PlaceSearch v-model="draft.location" v-model:point="draft.point" class="full" />
      <PlaceMap v-if="draft.point" class="full mb-2" :height="160" :markers="[{ ...draft.point, label: draft.location }]" />

      <v-textarea
        v-model="draft.description"
        auto-grow
        class="full"
        label="Beschreibung"
        rows="3"
      />

      <GroupSelect
        class="full"
        closable-chips
        hint="Eine Gruppe gilt auch für ihre Untergruppen."
        :item-props="groupProps"
        label="Für Gruppen"
        :model-value="draft.groups"
        persistent-hint
        @update:model-value="(v) => setDraftGroups(v as string[])"
      />

      <div class="full">
        <div class="form-section-title mb-2">Anhänge</div>

        <v-list v-if="draft.attachments.length > 0" class="mb-2 py-0" density="compact">
          <v-list-item
            v-for="a in draft.attachments"
            :key="a.path"
            class="px-0"
            prepend-icon="mdi-paperclip"
            :subtitle="formatSize(a.size)"
            :title="a.name"
          >
            <template #append>
              <v-btn
                aria-label="Anhang entfernen"
                icon="mdi-close"
                size="small"
                variant="text"
                @click="removeAttachment(a)"
              />
            </template>
          </v-list-item>
        </v-list>

        <v-file-upload
          v-model="newFiles"
          clearable
          multiple
          show-size
          title="Dateien hierher ziehen"
        />
      </div>

      <template v-if="registrationPossible">
        <div class="full">
          <div class="form-section-title mb-1">Anmeldung</div>

          <v-switch
            v-model="draft.registration"
            hide-details
            label="Sollen sich Teilnehmende über einen Link anmelden?"
          />

          <div v-if="!draft.registration" class="text-medium-emphasis text-body-small">
            Der Link funktioniert auch ohne Konto, z. B. für neue Familien. Eltern können mehrere Kinder auf einmal anmelden.
          </div>
        </div>

        <template v-if="draft.registration">
          <v-date-input
            v-model="draft.deadlineDate"
            clearable
            :hint="deadlineHint"
            label="Anmeldeschluss"
            persistent-hint
          />

          <v-text-field v-model="draft.deadlineTime" :disabled="!draft.deadlineDate" label="Uhrzeit" type="time" />

          <v-text-field
            v-model="draft.fee"
            label="Kosten pro Person"
            min="0"
            :rules="[nonNegative]"
            step="0.01"
            suffix="€"
            type="number"
          />

          <v-textarea
            v-model="draft.info"
            auto-grow
            class="full"
            hint="Steht im Formular und in der Bestätigung, z. B. Bankverbindung oder was mitzubringen ist"
            label="Hinweise zur Anmeldung"
            persistent-hint
            rows="2"
          />

          <div class="full">
            <div class="text-body-medium mb-1">
              Abgefragt werden Name, Geburtsdatum{{ healthLabels }} und die Kontaktdaten. Dazu eigene Fragen:
            </div>

            <RegistrationFieldsEditor v-model="draft.fields" />
          </div>
        </template>
      </template>

      <div v-if="canAnnounce" class="full">
        <v-switch
          v-model="draft.announce"
          hide-details
          label="Auch als Ankündigung veröffentlichen"
        />

        <div class="text-medium-emphasis text-body-small">
          Nach dem Speichern öffnet sich die Ankündigung vorausgefüllt; du kannst alles noch ändern.
        </div>
      </div>
    </div>
  </FormDialog>
</template>

<script lang="ts" setup>
  import type { GroupNode } from '@/stores/organization'
  import type { Attachment, Event, RegistrationField } from '@/types/db'
  import type { Point } from '@/utils/geo'
  import type { Freq } from '@/utils/recurrence'
  import { differenceInMinutes, format, parseISO } from 'date-fns'
  import { de } from 'date-fns/locale'
  import { computed, defineAsyncComponent, ref } from 'vue'
  import RegistrationFieldsEditor from '@/components/calendar/RegistrationFieldsEditor.vue'
  import FormDialog from '@/components/FormDialog.vue'
  import GroupSelect from '@/components/groups/GroupSelect.vue'
  import PlaceSearch from '@/components/map/PlaceSearch.vue'
  import { requestAnnouncement } from '@/composables/announcement'
  import { useDraft } from '@/composables/draft'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { prefillFromEvent } from '@/utils/announcements'
  import { autofocus } from '@/utils/device'
  import { combine, dayAfterIso, lastDay, startOfDayIso } from '@/utils/events'
  import { ancestors, topmost } from '@/utils/groups'
  import { toKey } from '@/utils/keys'
  import { freqLabel, MAX_OCCURRENCES, occurrences } from '@/utils/recurrence'
  import { formatSize, safeFileName } from '@/utils/storage'

  // Leaflet is only loaded when a map is shown
  const PlaceMap = defineAsyncComponent(() => import('@/components/map/PlaceMap.vue'))

  const props = defineProps<{
    /** the event to edit, with its group ids; without it a new event is created */
    event?: Event & { groups: string[] }
    /** preset day for a new event */
    day?: Date
  }>()
  const emit = defineEmits<{ saved: [id: string] }>()

  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notify = useNotify()
  const open = ref(false)
  const newFiles = ref<File[]>([])
  const removed = ref<Attachment[]>([])
  const repeat = ref<'none' | Freq>('none')
  const repeatUntil = ref<Date | null>(null)
  const scope = ref<'one' | 'following'>('one')

  interface Draft {
    title: string
    calendar_id: string | null
    chronik: 'calendar' | 'yes' | 'no'
    feed: boolean
    all_day: boolean
    startDate: Date | null
    startTime: string
    endDate: Date | null
    endTime: string
    location: string
    point: Point | null
    description: string
    groups: string[]
    attachments: Attachment[]
    registration: boolean
    deadlineDate: Date | null
    deadlineTime: string
    fee: string | number | null
    info: string
    fields: RegistrationField[]
    awards: boolean
    announce: boolean
  }
  const { draft, reset: resetDraft } = useDraft(open, () => props.event, build)

  function empty (): Draft {
    return {
      title: '', calendar_id: null, chronik: 'calendar', feed: false, all_day: false, startDate: props.day ?? new Date(), startTime: '18:00',
      endDate: null, endTime: '20:00', location: '', point: null, description: '', groups: [], attachments: [],
      registration: false, deadlineDate: null, deadlineTime: '23:59', fee: null, info: '', fields: [], awards: false, announce: false,
    }
  }

  function build (e: (Event & { groups: string[] }) | undefined): Draft {
    if (!e) {
      return empty()
    }
    const start = parseISO(e.starts_at)
    const end = lastDay(e)
    return {
      title: e.title, calendar_id: e.calendar_id, chronik: e.in_chronik === true ? 'yes' : (e.in_chronik === false ? 'no' : 'calendar'), feed: !!e.feed_enabled, awards: !!e.awards_enabled, all_day: e.all_day, startDate: start,
      startTime: format(start, 'HH:mm'), endDate: e.ends_at ? end : null, endTime: format(end, 'HH:mm'),
      location: e.location, point: typeof e.location_lat === 'number' && typeof e.location_lon === 'number' ? { lat: e.location_lat, lon: e.location_lon } : null,
      description: e.description, groups: [...e.groups], attachments: [...(e.attachments ?? [])],
      registration: !!e.registration,
      deadlineDate: e.registration_deadline ? parseISO(e.registration_deadline) : null,
      deadlineTime: e.registration_deadline ? format(parseISO(e.registration_deadline), 'HH:mm') : '23:59',
      fee: e.registration_fee ?? null, info: e.registration_info ?? '',
      fields: e.registration_fields ?? [], announce: false,
    }
  }

  // "Auch als Ankündigung veröffentlichen": only for a single event (not a series) and with announcements.write
  const canAnnounce = computed(() => session.can('announcements.write') && scope.value === 'one' && (props.event ? !props.event.series_id : repeat.value === 'none'))

  async function openAnnouncement (id: string) {
    const { data } = await supabase.from('events')
      .select('id, title, description, starts_at, registration, registration_slug, registration_deadline')
      .eq('id', id)
      .single()
    if (data) {
      requestAnnouncement(prefillFromEvent(data, draft.value.groups))
    }
  }

  // a group reaches its subgroups: only the topmost groups are kept, subgroups of a chosen group are shown as included (#182)
  function setDraftGroups (ids: readonly string[]) {
    draft.value.groups = topmost(organization.tree, ids)
  }
  function groupProps (g: GroupNode) {
    const above = ancestors(organization.tree, g.id).find(a => draft.value.groups.includes(a.id))
    return above ? { disabled: true, subtitle: `in ${above.name} enthalten` } : {}
  }

  // a new event takes over the groups of its calendar, as long as none were chosen
  function suggestGroups (calendar: string | null) {
    const groups = organization.calendars.find(c => c.id === calendar)?.group_ids ?? []
    if (!props.event && draft.value.groups.length === 0 && groups.length > 0) {
      setDraftGroups(groups)
    }
  }

  function reset () {
    newFiles.value = []
    removed.value = []
    repeat.value = 'none'
    repeatUntil.value = null
    scope.value = 'one'
    resetDraft()
  }

  const required = (v: string) => !!v?.trim() || 'Bitte ausfüllen'
  const nonNegative = (v: unknown) => v === null || v === '' || Number(v) >= 0 || 'Nicht negativ'

  const chronikOptions = computed(() => [
    { value: 'calendar', title: `Wie der Kalender (${organization.calendars.find(c => c.id === draft.value.calendar_id)?.in_chronik ?? true ? 'ja' : 'nein'})` },
    { value: 'yes', title: 'Ja' },
    { value: 'no', title: 'Nein' },
  ])

  // registration: only if the calendar allows it, for single events (not when creating or changing a whole series)
  const registrationPossible = computed(() => scope.value === 'one' && repeat.value === 'none'
    && !!organization.calendars.find(c => c.id === draft.value.calendar_id)?.registration_enabled)
  const healthLabels = computed(() => organization.fieldsOf('health')
    .filter(f => f.key === 'diet' || f.key === 'allergies')
    .map(f => `, ${f.label}`)
    .join(''))
  const deadlineHint = computed(() => {
    const d = draft.value
    if (d.deadlineDate && d.startDate && combine(d.deadlineDate, d.deadlineTime || '23:59') > (times.value?.starts_at ?? '')) {
      return 'Liegt nach dem Beginn: Anmeldungen enden dann mit dem Beginn.'
    }
    return d.deadlineDate ? 'Wird kommuniziert; die Anmeldung schließt dann automatisch, wenn du sie nicht von Hand öffnest oder schließt.' : 'Ohne Anmeldeschluss: bis zum Beginn'
  })

  /** the registration columns of the event (switched off when its calendar doesn't allow it) */
  function registrationColumns () {
    const d = draft.value
    if (!registrationPossible.value) {
      return scope.value === 'one' && repeat.value === 'none' ? { registration: false } : {}
    }
    const keys = new Set(d.fields.map(f => f.key).filter(Boolean))
    return {
      registration: d.registration,
      registration_deadline: d.deadlineDate ? combine(d.deadlineDate, d.deadlineTime || '23:59') : null,
      registration_fee: d.fee === null || d.fee === '' ? null : Number(d.fee),
      registration_info: d.info?.trim() ?? '',
      registration_fields: d.fields.map(f => {
        const key = f.key || toKey(f.label, keys)
        keys.add(key)
        return { ...f, key, label: f.label.trim(), options: f.type === 'select' ? f.options : [] }
      }),
    }
  }
  const requiredDate = (v: unknown) => !!v || 'Bitte ein Datum wählen'
  const formatShort = (d: Date) => format(d, 'd. MMM yyyy', { locale: de })

  const repeatItems = computed(() => {
    const start = draft.value.startDate ?? new Date()
    return [
      { value: 'none', title: 'Nicht wiederholen' },
      ...(['weekly', 'biweekly', 'monthly', 'monthly_weekday'] as Freq[]).map(f => ({ value: f, title: freqLabel(f, start) })),
    ]
  })

  /** start and end of a date, from the draft's times */
  function timesFor (day: Date, endDay: Date) {
    const d = draft.value
    if (d.all_day) {
      return { starts_at: startOfDayIso(day), ends_at: dayAfterIso(endDay) }
    }
    return { starts_at: combine(day, d.startTime || '00:00'), ends_at: combine(endDay, d.endTime || d.startTime || '00:00') }
  }

  const times = computed(() => draft.value.startDate
    ? timesFor(draft.value.startDate, draft.value.endDate ?? draft.value.startDate)
    : null)
  const rangeError = computed(() => times.value && times.value.ends_at < times.value.starts_at
    ? 'Das Ende liegt vor dem Beginn.'
    : '')

  /** start dates of a new series (the first one is the event itself) */
  const dates = computed(() => {
    if (repeat.value === 'none' || !draft.value.startDate || !repeatUntil.value) {
      return []
    }
    return occurrences(draft.value.startDate, { freq: repeat.value, until: format(repeatUntil.value, 'yyyy-MM-dd') })
  })

  function removeAttachment (a: Attachment) {
    draft.value.attachments = draft.value.attachments.filter(x => x.path !== a.path)
    removed.value.push(a)
  }

  async function uploadFiles (orgId: string, id: string): Promise<Attachment[]> {
    const uploaded: Attachment[] = []
    for (const file of newFiles.value) {
      const path = `${orgId}/${id}/${crypto.randomUUID().slice(0, 8)}-${safeFileName(file.name)}`
      const up = await supabase.storage.from('events').upload(path, file, { contentType: file.type || undefined })
      if (up.error) {
        throw up.error
      }
      uploaded.push({ path, name: file.name, size: file.size, mime_type: file.type })
    }
    return uploaded
  }

  async function setGroups (orgId: string, eventIds: string[]) {
    const del = await supabase.from('event_groups').delete().in('event_id', eventIds)
    if (del.error) {
      throw del.error
    }
    if (draft.value.groups.length > 0) {
      const ins = await supabase.from('event_groups').insert(eventIds.flatMap(event_id =>
        draft.value.groups.map(group_id => ({ organization_id: orgId, event_id, group_id }))))
      if (ins.error) {
        throw ins.error
      }
    }
  }

  /** files are deleted only when no other event (e.g. of the same series) still uses them */
  async function removeUnusedFiles (paths: string[]) {
    const unused: string[] = []
    for (const path of paths) {
      const { count } = await supabase.from('events').select('id', { count: 'exact', head: true }).contains('attachments', JSON.stringify([{ path }]))
      if (!count) {
        unused.push(path)
      }
    }
    if (unused.length > 0) {
      await supabase.storage.from('events').remove(unused)
    }
  }

  async function save (): Promise<boolean> {
    if (rangeError.value || !times.value) {
      return false
    }
    try {
      const orgId = session.org!.id
      const d = draft.value
      const base = {
        title: d.title.trim(), calendar_id: d.calendar_id, all_day: d.all_day,
        location: d.location ?? '', location_lat: d.point?.lat ?? null, location_lon: d.point?.lon ?? null,
        description: d.description ?? '',
        awards_enabled: d.awards,
        // series events follow their calendar
        ...(scope.value === 'one' && repeat.value === 'none' ? { feed_enabled: d.feed } : {}),
        ...(scope.value === 'one' && repeat.value === 'none' ? { in_chronik: d.chronik === 'yes' ? true : (d.chronik === 'no' ? false : null) } : {}),
      }
      let id: string

      if (props.event && scope.value === 'following' && props.event.series_id) {
        // keep each date's day, apply time of day, duration and texts to this and all later dates
        id = props.event.id
        const { data, error } = await supabase.from('events').select('id, starts_at, ends_at, all_day, attachments').eq('series_id', props.event.series_id).gte('starts_at', props.event.starts_at)
        if (error) {
          throw error
        }
        const lengthDays = d.endDate && d.startDate ? Math.round(differenceInMinutes(d.endDate, d.startDate) / 1440) : 0
        const rows = (data as Event[]).map(e => {
          const day = parseISO(e.starts_at)
          const endDay = new Date(day)
          endDay.setDate(endDay.getDate() + lengthDays)
          return { id: e.id, organization_id: orgId, series_id: props.event!.series_id, ...base, ...timesFor(day, endDay) }
        })
        const up = await supabase.from('events').upsert(rows)
        if (up.error) {
          throw up.error
        }
        await setGroups(orgId, rows.map(r => r.id))
        const attachments = [...d.attachments, ...await uploadFiles(orgId, id)]
        await supabase.from('events').update({ attachments }).eq('id', id)
      } else if (props.event) {
        id = props.event.id
        const attachments = [...d.attachments, ...await uploadFiles(orgId, id)]
        const res = await supabase.from('events').update({ ...base, ...times.value, ...registrationColumns(), attachments }).eq('id', id)
        if (res.error) {
          throw res.error
        }
        await setGroups(orgId, [id])
      } else if (dates.value.length > 1) {
        // a new series: one row for the rule, one event per date
        const series = await supabase.from('event_series').insert({
          organization_id: orgId, rule: { freq: repeat.value, until: format(repeatUntil.value!, 'yyyy-MM-dd') },
        }).select('id').single()
        if (series.error) {
          throw series.error
        }
        const lengthDays = d.endDate ? Math.round(differenceInMinutes(d.endDate, d.startDate!) / 1440) : 0
        const rows = dates.value.map(day => {
          const endDay = new Date(day)
          endDay.setDate(endDay.getDate() + lengthDays)
          return { ...base, organization_id: orgId, series_id: series.data.id, ...timesFor(day, endDay) }
        })
        const res = await supabase.from('events').insert(rows).select('id, starts_at').order('starts_at')
        if (res.error) {
          throw res.error
        }
        const ids = res.data.map(r => r.id as string)
        id = ids[0]!
        const attachments = await uploadFiles(orgId, id)
        if (attachments.length > 0) {
          await supabase.from('events').update({ attachments }).in('id', ids)
        }
        await setGroups(orgId, ids)
      } else {
        const res = await supabase.from('events').insert({ ...base, ...times.value, ...registrationColumns(), organization_id: orgId }).select('id').single()
        if (res.error) {
          throw res.error
        }
        id = res.data.id
        const attachments = await uploadFiles(orgId, id)
        if (attachments.length > 0) {
          await supabase.from('events').update({ attachments }).eq('id', id)
        }
        await setGroups(orgId, [id])
      }

      if (removed.value.length > 0) {
        await removeUnusedFiles(removed.value.map(a => a.path))
      }
      notify.success(props.event
        ? (scope.value === 'following' ? 'Termin und alle folgenden gespeichert' : 'Termin gespeichert')
        : (dates.value.length > 1 ? `${dates.value.length} Termine angelegt` : `Termin „${base.title}“ angelegt`))
      emit('saved', id)
      if (d.announce && canAnnounce.value) {
        await openAnnouncement(id)
      }
      return true
    } catch (error) {
      notify.error(describeError(error as { code?: string, message?: string }))
      return false
    }
  }
</script>

<style scoped>
@media (min-width: 600px) {
  .full-sm {
    grid-column: auto;
  }
}
</style>
