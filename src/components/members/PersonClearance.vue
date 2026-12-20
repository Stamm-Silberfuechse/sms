<template>
  <v-card v-if="session.can('documents.read')" data-test="person-clearance" variant="flat">
    <v-card-item subtitle="Nur die Einsichtnahme, keine Kopie des Zeugnisses" title="Führungszeugnis">
      <template v-if="canWrite" #append>
        <v-btn
          data-test="clearance-add"
          prepend-icon="mdi-plus"
          size="small"
          variant="tonal"
          @click="open"
        >Einsichtnahme</v-btn>
      </template>
    </v-card-item>

    <v-card-text v-if="!loading && rows.length === 0" class="text-medium-emphasis pt-0">Noch keine Einsichtnahme eingetragen.</v-card-text>

    <v-list v-else lines="two">
      <v-list-item
        v-for="r in rows"
        :key="r.id"
        :data-test="`clearance-${r.checked_on}`"
        :subtitle="`Zeugnis vom ${formatDate(r.certificate_date)} · ${r.relevant_conviction ? 'einschlägige Verurteilung' : 'keine einschlägige Verurteilung'}${r.review_on ? ' · Wiedervorlage ' + formatDate(r.review_on) : ''}`"
        :title="`Eingesehen am ${formatDate(r.checked_on)}${r.by ? ' durch ' + r.by : ''}`"
      >
        <template #prepend>
          <v-icon class="mr-2" :color="r.relevant_conviction ? 'error' : 'success'" :icon="r.relevant_conviction ? 'mdi-alert-circle-outline' : 'mdi-check-circle-outline'" />
        </template>

        <template v-if="canWrite" #append>
          <v-btn
            aria-label="Löschen"
            icon="mdi-delete-outline"
            size="small"
            variant="text"
            @click="remove(r)"
          />
        </template>
      </v-list-item>
    </v-list>

    <FormDialog
      v-model="adding"
      :max-width="480"
      :on-submit="save"
      submit-text="Speichern"
      title="Einsichtnahme eintragen"
    >
      <v-date-input
        v-model="draft.checked_on"
        data-test="clearance-checked"
        label="Eingesehen am"
        :rules="[(v: Date | null) => !!v || 'Bitte ein Datum']"
      />

      <v-date-input
        v-model="draft.certificate_date"
        class="mt-1"
        data-test="clearance-certificate"
        label="Datum des Zeugnisses"
        :rules="[(v: Date | null) => !!v || 'Bitte ein Datum']"
      />

      <v-switch
        v-model="draft.relevant_conviction"
        color="error"
        data-test="clearance-conviction"
        hide-details
        label="Einschlägige Verurteilung (§ 72a SGB VIII)"
      />

      <v-date-input
        v-model="draft.review_on"
        class="mt-3"
        clearable
        hint="Leer = fünf Jahre nach dem Zeugnis"
        label="Wiedervorlage"
        persistent-hint
      />
    </FormDialog>
  </v-card>
</template>

<script lang="ts" setup>
  // The inspection of a police certificate (#229, § 72a Abs. 5 SGB VIII): only that it was seen, its date and whether there is a relevant
  // conviction. No copy of the certificate is kept; the records go six months after the end of the activity. documents.read / documents.write.
  import { addYears } from 'date-fns'
  import { computed, onMounted, reactive, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { dateToIso, formatDate } from '@/utils/format'

  interface Row { id: string, checked_on: string, certificate_date: string, relevant_conviction: boolean, review_on: string | null, by: string }

  const props = defineProps<{ personId: string }>()
  const session = useSessionStore()
  const notify = useNotify()
  const rows = ref<Row[]>([])
  const loading = ref(true)
  const adding = ref(false)
  const draft = reactive<{ checked_on: Date | null, certificate_date: Date | null, relevant_conviction: boolean, review_on: Date | null }>({
    checked_on: new Date(), certificate_date: null, relevant_conviction: false, review_on: null,
  })
  const canWrite = computed(() => session.can('documents.write'))

  async function load () {
    const { data, error } = await supabase.from('person_clearances')
      .select('id, checked_on, certificate_date, relevant_conviction, review_on, checked_by')
      .eq('person_id', props.personId)
      .order('checked_on', { ascending: false })
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    const ids = [...new Set((data ?? []).map(r => r.checked_by).filter(Boolean))] as string[]
    const names = new Map<string, string>()
    if (ids.length > 0) {
      const { data: a } = await supabase.from('accounts').select('id, name').in('id', ids)
      for (const x of a ?? []) {
        names.set(x.id as string, x.name as string)
      }
    }
    rows.value = (data ?? []).map(r => ({ ...r, by: names.get(r.checked_by as string) ?? '' })) as Row[]
  }

  function open () {
    Object.assign(draft, { checked_on: new Date(), certificate_date: null, relevant_conviction: false, review_on: null })
    adding.value = true
  }

  async function save (): Promise<boolean> {
    if (!draft.checked_on || !draft.certificate_date) {
      return false
    }
    const review = draft.review_on ?? addYears(draft.certificate_date, 5)
    const { error } = await supabase.from('person_clearances').insert({
      organization_id: session.org!.id,
      person_id: props.personId,
      checked_on: dateToIso(draft.checked_on),
      certificate_date: dateToIso(draft.certificate_date),
      relevant_conviction: draft.relevant_conviction,
      review_on: dateToIso(review),
    })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success('Einsichtnahme gespeichert')
    await load()
    return true
  }

  async function remove (r: Row) {
    if (!await confirm({ title: 'Eintrag löschen?', text: `Die Einsichtnahme vom ${formatDate(r.checked_on)} wird gelöscht.`, action: 'Löschen' })) {
      return
    }
    const { error } = await supabase
      .from('person_clearances')
      .delete()
      .eq('id', r.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    await load()
  }

  onMounted(load)
</script>
