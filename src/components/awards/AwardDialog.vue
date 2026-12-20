<template>
  <FormDialog
    v-model="open"
    :on-submit="save"
    :submit-text="award ? 'Speichern' : 'Verleihen'"
    :subtitle="subtitle"
    :title="award ? 'Verleihung bearbeiten' : 'Auszeichnung verleihen'"
    @open="onOpen"
  >
    <template #activator="{ props: activator }">
      <slot name="activator" :props="activator" />
    </template>

    <div class="form-grid">
      <v-autocomplete
        v-if="candidates.length > 1 && !award"
        v-model="draft.persons"
        chips
        class="full"
        closable-chips
        item-title="name"
        item-value="id"
        :items="candidates"
        label="Wer?"
        multiple
        :rules="[(v: string[]) => v.length > 0 || 'Bitte mindestens eine Person wählen']"
      />

      <v-select
        v-model="draft.stage"
        class="full"
        :disabled="!!award"
        item-title="title"
        item-value="value"
        :items="stageItems"
        label="Stufe"
        :rules="[(v: string | null) => !!v || 'Bitte eine Stufe wählen']"
      >
        <template #selection="{ item }">
          <AwardBadge
            :badge="item.badge"
            class="mr-2"
            :color="item.color"
            :kind="item.kind"
            :size="24"
          />{{ item.title }}
        </template>

        <template #item="{ props: itemProps, item }">
          <v-list-item v-bind="itemProps" :subtitle="item.track">
            <template #prepend>
              <AwardBadge
                :badge="item.badge"
                class="mr-3"
                :color="item.color"
                :kind="item.kind"
                :size="32"
              />
            </template>
          </v-list-item>
        </template>
      </v-select>

      <v-date-input v-model="draft.date" label="Verliehen am" :rules="[(v: Date | null) => !!v || 'Bitte ein Datum']" />

      <v-autocomplete
        v-if="!fixedEvent"
        v-model="draft.eventId"
        clearable
        item-title="label"
        item-value="id"
        :items="events"
        label="Bei Termin (optional)"
        prepend-inner-icon="mdi-calendar-outline"
      />

      <v-text-field v-model="draft.note" class="full" label="Notiz (optional)" />

      <div v-if="skipped.length > 0" class="full text-body-small text-medium-emphasis">
        Schon verliehen: {{ skipped.join(', ') }} – bleibt, wie es ist.
      </div>
    </div>
  </FormDialog>
</template>

<script lang="ts" setup>
  // Awards a stage (or edits an award): to one person (member page) or to several at once (event
  // page, with the event fixed). Someone who has the stage already is left as is.
  import type { Event, PersonAward } from '@/types/db'
  import { format, parseISO } from 'date-fns'
  import { computed, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import AwardBadge from './AwardBadge.vue'

  interface Candidate { id: string, name: string, stages?: string[] }

  const props = defineProps<{
    organizationId: string
    /** who can get it; one: preselected */
    candidates: Candidate[]
    /** the event (event page): fixed, its date is the default */
    fixedEvent?: Pick<Event, 'id' | 'title' | 'starts_at'> | null
    /** editing an existing award */
    award?: PersonAward | null
  }>()
  const emit = defineEmits<{ saved: [], open: [] }>()

  const organization = useOrganizationStore()
  const notify = useNotify()
  const open = ref(false)
  const events = ref<{ id: string, label: string }[]>([])
  const draft = ref({ persons: [] as string[], stage: null as string | null, date: new Date() as Date | null, eventId: null as string | null, note: '' })

  const stageItems = computed(() => organization.awards.flatMap(track => track.stages.map(s => ({
    value: s.key, title: s.name, track: track.name, color: track.color, kind: track.kind, badge: s.badge_color,
  }))))
  const subtitle = computed(() => props.fixedEvent ? `bei „${props.fixedEvent.title}“` : undefined)
  // persons who have the chosen stage already
  const skipped = computed(() => props.award || !draft.value.stage
    ? []
    : props.candidates.filter(c => draft.value.persons.includes(c.id) && c.stages?.includes(draft.value.stage!)).map(c => c.name))

  function onOpen () {
    emit('open')
    reset()
  }

  async function reset () {
    const a = props.award
    draft.value = a
      ? { persons: [a.person_id], stage: a.stage, date: parseISO(a.awarded_on), eventId: a.event_id, note: a.note }
      : {
        persons: props.candidates.length === 1 ? [props.candidates[0]!.id] : [],
        stage: null,
        date: props.fixedEvent ? parseISO(props.fixedEvent.starts_at) : new Date(),
        eventId: props.fixedEvent?.id ?? null,
        note: '',
      }
    if (!props.fixedEvent && events.value.length === 0) {
      // events of the last two years where Halstücher are awarded, latest first
      const since = new Date(Date.now() - 2 * 365 * 24 * 3600 * 1000).toISOString()
      const { data } = await supabase.from('events').select('id, title, starts_at').eq('organization_id', props.organizationId).eq('awards_enabled', true).gte('starts_at', since).lte('starts_at', new Date().toISOString()).order('starts_at', { ascending: false }).limit(300)
      events.value = (data ?? []).map(e => ({ id: e.id as string, label: `${e.title} (${format(parseISO(e.starts_at as string), 'dd.MM.yyyy')})` }))
    }
  }

  async function save (): Promise<boolean> {
    const d = draft.value
    const fields = { awarded_on: format(d.date!, 'yyyy-MM-dd'), event_id: d.eventId, note: d.note.trim() }
    if (props.award) {
      const { error } = await supabase.from('person_awards').update(fields).eq('id', props.award.id)
      if (error) {
        notify.error(describeError(error))
        return false
      }
      notify.success('Gespeichert')
      emit('saved')
      return true
    }
    const rows = d.persons
      .filter(id => !props.candidates.find(c => c.id === id)?.stages?.includes(d.stage!))
      .map(person_id => ({ organization_id: props.organizationId, person_id, stage: d.stage, ...fields }))
    if (rows.length === 0) {
      notify.info('Alle Gewählten haben diese Stufe schon.')
      return true
    }
    const { error } = await supabase.from('person_awards').upsert(rows, { onConflict: 'person_id,stage', ignoreDuplicates: true })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    const stage = organization.stageByKey.get(d.stage!)
    notify.success(rows.length === 1 ? `${stage?.name ?? 'Stufe'} verliehen` : `${stage?.name ?? 'Stufe'} an ${rows.length} verliehen`)
    emit('saved')
    return true
  }
</script>
