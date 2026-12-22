<template>
  <v-card variant="flat">
    <v-card-item>
      <v-card-title>{{ past ? 'Teilnahme' : 'Anmeldung' }}</v-card-title>

      <v-card-subtitle>
        <span v-if="past">Anmeldung ist vorbei</span>
        <span v-else :class="status.color === 'warning' ? 'text-warning' : undefined">{{ status.label }}</span>
      </v-card-subtitle>

      <template v-if="event.registration_slug" #append>
        <div v-if="manager && !past" class="d-flex ga-1 mr-2">
          <v-btn v-if="!closed" prepend-icon="mdi-lock-outline" variant="tonal" @click="setState('closed')">Anmeldung schließen</v-btn>
          <v-btn v-else prepend-icon="mdi-lock-open-variant-outline" variant="tonal" @click="setState('open')">Wieder öffnen</v-btn>

          <v-menu v-if="event.registration_state && event.registration_state !== 'auto'">
            <template #activator="{ props: menu }">
              <v-btn v-bind="menu" aria-label="Mehr" icon="mdi-dots-vertical" variant="text" />
            </template>

            <v-list density="compact">
              <v-list-item prepend-icon="mdi-clock-check-outline" title="Automatisch (nach Frist)" @click="setState('auto')" />
            </v-list>
          </v-menu>
        </div>

        <v-btn
          v-if="!closed"
          color="primary"
          :href="link"
          prepend-icon="mdi-account-plus-outline"
          target="_blank"
          variant="flat"
        >
          Anmelden
        </v-btn>
      </template>
    </v-card-item>

    <v-card-text class="d-flex flex-column ga-3">
      <div class="d-flex flex-wrap ga-2">
        <v-chip v-if="event.registration_fee !== null && event.registration_fee !== undefined" prepend-icon="mdi-cash" variant="tonal">
          {{ event.registration_fee === 0 ? 'Kostenlos' : `${formatEuro(event.registration_fee)} pro Person` }}
        </v-chip>

        <v-chip v-if="reader" color="primary" prepend-icon="mdi-account-check-outline" variant="tonal">
          {{ counts.registered }} angemeldet
        </v-chip>

        <v-chip v-if="reader && fee" prepend-icon="mdi-cash-check" variant="tonal">
          {{ counts.paid }} von {{ counts.registered }} bezahlt
        </v-chip>

        <v-btn
          v-if="reader && fee"
          data-test="payments-open"
          prepend-icon="mdi-table-cog"
          size="small"
          variant="tonal"
          @click="paymentsOpen = true"
        >Zahlungen</v-btn>

        <v-chip v-if="reader && past" color="success" prepend-icon="mdi-account-check" variant="tonal">
          {{ counts.attended }} von {{ counts.registered }} waren da
        </v-chip>
      </div>

      <div v-if="canDebit || debits.length > 0" class="d-flex flex-column ga-2">
        <div v-for="d in debits" :key="d.id" class="d-flex flex-wrap align-center ga-2 text-body-medium">
          <v-icon icon="mdi-bank-transfer-in" size="small" />
          <span>Eingezogen am {{ formatDate(d.collection_date) }}, {{ d.person_ids.length }} Mitglieder, {{ formatEuro(Number(d.total)) }}</span>
          <v-btn size="small" variant="text" @click="downloadSepa(event.organization_id, d.sepa_run_id)">XML herunterladen</v-btn>
        </div>

        <div v-if="canDebit"><EventDebitDialog :event="event" @done="afterDebit" /></div>
      </div>

      <div v-if="event.registration_slug && !past" class="link-row">
        <v-text-field
          density="compact"
          hide-details
          label="Link zur Anmeldung"
          :model-value="link"
          readonly
          variant="outlined"
        />

        <v-btn aria-label="Link kopieren" icon="mdi-content-copy" variant="text" @click="copy(link, 'Link kopiert')" />
      </div>

      <div v-if="event.registration_info" class="text-body-medium" style="white-space: pre-line;">{{ event.registration_info }}</div>
    </v-card-text>

    <!-- organizers (and registrations.read): everyone who registered -->
    <template v-if="reader">
      <v-divider />

      <div class="d-flex flex-wrap align-center ga-2 px-4 pt-3">
        <v-btn-toggle
          v-model="filter"
          color="primary"
          density="compact"
          divided
          mandatory
          variant="outlined"
        >
          <v-btn value="active">Aktiv</v-btn>
          <v-btn value="all">Alle</v-btn>
        </v-btn-toggle>

        <v-spacer />

        <v-btn
          v-if="manager && past && counts.unrecorded > 0"
          prepend-icon="mdi-account-multiple-check-outline"
          variant="text"
          @click="markAllAttended"
        >
          Alle waren da
        </v-btn>

        <v-btn :disabled="rows.length === 0" prepend-icon="mdi-file-delimited-outline" variant="text" @click="exportCsv">CSV</v-btn>
      </div>

      <!-- phones: one compact entry per participant -->
      <v-list v-if="xs" lines="three">
        <v-list-item v-for="r in shown" :key="r.id" class="px-4" :to="r.person_id ? { name: 'member', params: { id: r.person_id } } : undefined">
          <v-list-item-title class="font-weight-medium">{{ r.first_name }} {{ r.last_name }}</v-list-item-title>

          <div class="d-flex flex-wrap align-center ga-1 my-1">
            <v-chip :color="STATUS_COLORS[r.status]" size="x-small" variant="tonal">{{ STATUS_LABELS[r.status] }}</v-chip>

            <v-chip
              v-if="fee && r.status === 'registered'"
              :color="r.paid ? 'success' : 'warning'"
              :prepend-icon="r.paid ? 'mdi-check' : 'mdi-cash-clock'"
              size="x-small"
              variant="tonal"
            >{{ paymentLine(r) }}</v-chip>

            <v-chip v-if="r.attended === false" color="error" size="x-small" variant="tonal">nicht da</v-chip>
            <span class="text-body-small text-medium-emphasis">{{ personLine(r) }}</span>
          </div>

          <div class="text-body-small">
            <span v-if="detailLine(r)">{{ detailLine(r) }}</span>
            <div v-if="r.allergies" class="text-error">{{ r.allergies }}</div>

            <div class="text-medium-emphasis">
              {{ r.submission.contact_name }} · <a class="text-primary" :href="`mailto:${r.submission.contact_email}`" @click.stop>{{ r.submission.contact_email }}</a>
            </div>
          </div>

          <template #append>
            <!-- the entry itself links to the member -->
            <div class="d-flex flex-column align-center" @click.stop>
              <v-checkbox-btn
                v-if="past"
                aria-label="War da"
                color="success"
                :disabled="!manager || r.status !== 'registered'"
                :model-value="r.attended === true"
                @update:model-value="setAttended(r, !!$event)"
              />

              <RegistrationActions
                v-if="manager"
                :can-take-over="session.can('persons.write')"
                :registration="r"
                @remove="remove(r)"
                @status="s => setStatus(r, s)"
                @take-over="takeOver(r)"
              />
            </div>
          </template>
        </v-list-item>

        <v-list-item v-if="!loading && shown.length === 0" class="text-medium-emphasis" title="Noch keine Anmeldungen." />
      </v-list>

      <v-data-table
        v-else
        class="mt-2"
        density="comfortable"
        :headers="headers"
        hide-default-footer
        item-value="id"
        :items="shown"
        :items-per-page="-1"
        :loading="loading"
        no-data-text="Noch keine Anmeldungen."
      >
        <template #item.name="{ item }">
          <div class="py-1">
            <router-link
              v-if="item.person_id"
              class="font-weight-medium text-primary text-decoration-none"
              :to="{ name: 'member', params: { id: item.person_id } }"
            >
              {{ item.first_name }} {{ item.last_name }}
            </router-link>

            <span v-else class="font-weight-medium">{{ item.first_name }} {{ item.last_name }}</span>
            <div class="text-body-small text-medium-emphasis">{{ personLine(item) }}</div>
          </div>
        </template>

        <template #item.status="{ item }">
          <v-chip :color="STATUS_COLORS[item.status]" size="small" variant="tonal">{{ STATUS_LABELS[item.status] }}</v-chip>
        </template>

        <template #item.attended="{ item }">
          <v-checkbox-btn
            aria-label="War da"
            color="success"
            :disabled="!manager || item.status !== 'registered'"
            :model-value="item.attended === true"
            @update:model-value="setAttended(item, !!$event)"
          />
        </template>

        <template #item.paid="{ item }">
          <v-chip
            v-if="item.status === 'registered'"
            :color="item.paid ? 'success' : 'warning'"
            :prepend-icon="item.paid ? (item.payment_method ? PAYMENT_ICONS[item.payment_method] : 'mdi-check') : 'mdi-cash-clock'"
            size="small"
            variant="tonal"
          >{{ paymentLine(item) }}</v-chip>
        </template>

        <template #item.details="{ item }">
          <div class="text-body-small py-1">
            <div v-if="item.diet">{{ item.diet }}</div>
            <div v-if="item.allergies" class="text-error">{{ item.allergies }}</div>

            <div v-for="f in fields" :key="f.key">
              <template v-if="answerText(f, item.answers?.[f.key])">{{ f.label }}: {{ answerText(f, item.answers?.[f.key]) }}</template>
            </div>
          </div>
        </template>

        <template #item.contact="{ item }">
          <div class="text-body-small py-1">
            <div>{{ item.submission.contact_name }}</div>
            <a class="text-primary" :href="`mailto:${item.submission.contact_email}`">{{ item.submission.contact_email }}</a>

            <div v-if="item.submission.contact_phone">
              <a class="text-primary" :href="`tel:${item.submission.contact_phone}`">{{ item.submission.contact_phone }}</a>
            </div>

            <div v-if="item.submission.comment" class="text-medium-emphasis">„{{ item.submission.comment }}“</div>

            <v-btn
              v-if="signedIds.has(item.submission_id)"
              class="ml-n2 mt-1"
              data-test="signature-view"
              prepend-icon="mdi-draw-pen"
              size="x-small"
              variant="text"
              @click="showSignature(item.submission_id, item.submission.contact_name)"
            >Unterschrift</v-btn>
          </div>
        </template>

        <template #item.actions="{ item }">
          <RegistrationActions
            v-if="manager"
            :can-take-over="session.can('persons.write')"
            :registration="item"
            @remove="remove(item)"
            @status="s => setStatus(item, s)"
            @take-over="takeOver(item)"
          />
        </template>
      </v-data-table>
    </template>

    <!-- parents: their own registrations -->
    <template v-else-if="rows.length > 0">
      <v-divider />

      <v-list>
        <v-list-subheader>Deine Anmeldungen</v-list-subheader>

        <v-list-item
          v-for="r in rows"
          :key="r.id"
          :subtitle="r.attended === true ? 'war dabei' : STATUS_LABELS[r.status]"
          :title="`${r.first_name} ${r.last_name}`"
        >
          <template v-if="!closed && r.status !== 'cancelled'" #append>
            <v-btn prepend-icon="mdi-account-remove-outline" size="small" variant="text" @click="cancel(r)">Abmelden</v-btn>
          </template>
        </v-list-item>
      </v-list>
    </template>

    <!-- the signature of a registration: only for those who may see it (signatures.read) -->
    <EventPayments
      v-if="fee"
      v-model="paymentsOpen"
      :event="event"
      :manager="manager"
      :rows="rows"
    />

    <v-dialog v-model="signature.open" max-width="640">
      <v-card data-test="signature-card" :subtitle="signature.meta" :title="`Unterschrift: ${signature.name}`">
        <v-card-text>
          <v-progress-linear v-if="signature.loading" color="primary" indeterminate />

          <img
            v-else-if="signature.url"
            alt="Unterschrift"
            class="signature-img"
            data-test="signature-image"
            :src="signature.url"
          >
        </v-card-text>

        <v-card-actions>
          <v-spacer />
          <v-btn @click="signature.open = false">Schließen</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-card>
</template>

<script lang="ts" setup>
  import type { Event, RegistrationStatus } from '@/types/db'
  import type { RegistrationRow } from '@/utils/registrations'
  import { computed, onBeforeUnmount, onMounted, onUnmounted, reactive, ref } from 'vue'
  import { useDisplay } from 'vuetify'
  import EventPayments from '@/components/calendar/EventPayments.vue'
  import RegistrationActions from '@/components/calendar/RegistrationActions.vue'
  import EventDebitDialog from '@/components/finance/EventDebitDialog.vue'
  import { useClipboard } from '@/composables/clipboard'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError, apiImage } from '@/utils/api'
  import { download } from '@/utils/csv'
  import { downloadSepa } from '@/utils/finance'
  import { age, formatDate, formatEuro } from '@/utils/format'
  import { PAYMENT_ICONS, paymentLine } from '@/utils/payments'
  import { answerText, closedReason, registrationLink, registrationsCsv, registrationStatus, STATUS_COLORS, STATUS_LABELS } from '@/utils/registrations'
  import { loadRegistrationSecrets, logSensitiveExport, type RegistrationSecrets } from '@/utils/sensitive'

  const props = defineProps<{ event: Event & { groups: string[] } }>()
  const emit = defineEmits<{ changed: [] }>()

  const session = useSessionStore()
  const notify = useNotify()
  const { copy } = useClipboard()
  const { xs } = useDisplay()

  const rows = ref<RegistrationRow[]>([])
  const loading = ref(false)
  const filter = ref<'active' | 'all'>('active')
  const paymentsOpen = ref(false)

  const manager = computed(() => session.can('registrations.write') || props.event.groups.some(g => session.ledGroups.has(g)))
  // registrations.read: the lists, without changing anything
  const reader = computed(() => manager.value || session.can('registrations.read'))
  const closed = computed(() => closedReason(props.event))
  const status = computed(() => registrationStatus(props.event))
  // once the event has started, the list is about who took part
  const past = computed(() => new Date(props.event.starts_at) <= new Date())
  const link = computed(() => registrationLink(props.event.registration_slug ?? ''))
  const fields = computed(() => props.event.registration_fields ?? [])
  const fee = computed(() => props.event.registration_fee ?? 0)
  const shown = computed(() => filter.value === 'all' ? rows.value : rows.value.filter(r => r.status !== 'cancelled'))
  const counts = computed(() => ({
    registered: rows.value.filter(r => r.status === 'registered').length,
    paid: rows.value.filter(r => r.status === 'registered' && r.paid).length,
    attended: rows.value.filter(r => r.status === 'registered' && r.attended).length,
    unrecorded: rows.value.filter(r => r.status === 'registered' && r.attended === null).length,
  }))

  const headers = computed(() => [
    { title: 'Name', key: 'name', sortable: true, value: (r: RegistrationRow) => `${r.last_name} ${r.first_name}` },
    { title: 'Status', key: 'status' },
    ...(past.value ? [{ title: 'Da', key: 'attended', width: 64 }] : []),
    ...(fee.value ? [{ title: 'Bezahlt', key: 'paid', width: 210 }] : []),
    { title: 'Angaben', key: 'details', sortable: false },
    { title: 'Kontakt', key: 'contact', sortable: false },
    { title: '', key: 'actions', sortable: false, align: 'end' as const, width: 48 },
  ])

  function personLine (r: RegistrationRow) {
    return [r.birthday ? `${age(r.birthday)} Jahre` : '', r.person_id ? '' : 'noch kein Mitglied']
      .filter(Boolean)
      .join(' · ')
  }
  function detailLine (r: RegistrationRow) {
    return [r.diet, ...fields.value.map(f => {
      const answer = answerText(f, r.answers?.[f.key])
      return answer ? `${f.label}: ${answer}` : ''
    })].filter(Boolean).join(' · ')
  }

  // direct debit: the treasurer, once the registration is closed and the event has a fee
  const canDebit = computed(() => session.can('fees.write') && session.can('bank.read') && Number(fee.value) > 0 && !!closed.value && !past.value)
  const debits = ref<Array<{ id: string, sepa_run_id: string, collection_date: string, person_ids: string[], total: string }>>([])

  async function loadDebits () {
    if (!session.can('fees.read')) {
      return
    }
    const { data } = await supabase.from('event_debits').select('id, sepa_run_id, collection_date, person_ids, total').eq('event_id', props.event.id).order('created_at')
    debits.value = (data ?? []) as typeof debits.value
  }

  async function afterDebit () {
    await Promise.all([load(), loadDebits()])
  }

  async function load () {
    loading.value = true
    const { data, error } = await supabase.from('event_registrations')
      .select('*, submission:registration_submissions(*)')
      .eq('event_id', props.event.id)
      .order('created_at')
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    rows.value = await withSecrets(data as RegistrationRow[])
    await loadSignatures(rows.value.map(r => r.submission_id))
  }

  // which registrations carry a signature (visible only with signatures.read, the database filters)
  const signedIds = ref(new Set<string>())
  async function loadSignatures (submissionIds: string[]) {
    if (!session.can('signatures.read') || submissionIds.length === 0) {
      signedIds.value = new Set()
      return
    }
    const { data } = await supabase.from('registration_signatures').select('submission_id').in('submission_id', [...new Set(submissionIds)])
    signedIds.value = new Set((data ?? []).map(r => r.submission_id as string))
  }

  const signature = reactive({ open: false, loading: false, url: '', name: '', meta: '' })
  async function showSignature (submissionId: string, name: string) {
    Object.assign(signature, { open: true, loading: true, url: '', name, meta: '' })
    try {
      const { url, signedAt } = await apiImage(`/registrations/${submissionId}/signature`)
      signature.url = url
      signature.meta = `unterschrieben am ${formatDate(signedAt)}`
    } catch (error) {
      signature.open = false
      notify.error(error instanceof ApiError ? error.message : 'Die Unterschrift lässt sich nicht öffnen.')
    } finally {
      signature.loading = false
    }
  }
  onBeforeUnmount(() => {
    if (signature.url) {
      URL.revokeObjectURL(signature.url)
    }
  })

  // diet, allergies and answers are stored encrypted: sms-api decrypts them (and logs it), fetched again only when
  // something of them changed (live updates reload the list)
  const secrets = new Map<string, { stored: string, values: RegistrationSecrets }>()
  const storedOf = (r: RegistrationRow) => JSON.stringify([r.diet, r.allergies, r.answers])
  async function withSecrets (list: RegistrationRow[]): Promise<RegistrationRow[]> {
    if (list.some(r => secrets.get(r.id)?.stored !== storedOf(r))) {
      try {
        const fresh = await loadRegistrationSecrets(props.event.id, 'Anmeldungen')
        for (const r of list) {
          secrets.set(r.id, { stored: storedOf(r), values: fresh[r.id] ?? { diet: null, allergies: null, answers: {} } })
        }
      } catch (error) {
        notify.error(error instanceof ApiError ? error.message : 'Ernährung und Allergien konnten nicht geladen werden.')
      }
    }
    return list.map(r => {
      const v = secrets.get(r.id)?.values
      return { ...r, diet: v?.diet ?? '', allergies: v?.allergies ?? '', answers: v?.answers ?? {} }
    })
  }

  async function update (r: RegistrationRow, change: Partial<RegistrationRow>, message: string) {
    const { error } = await supabase.from('event_registrations').update(change).eq('id', r.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    Object.assign(r, change)
    notify.success(message)
  }

  const setAttended = (r: RegistrationRow, attended: boolean) => update(r, { attended }, attended ? `${r.first_name} war da` : `${r.first_name} war nicht da`)
  const setStatus = (r: RegistrationRow, status: RegistrationStatus) => update(r, { status }, `${r.first_name}: ${STATUS_LABELS[status]}`)

  /** everyone registered whose attendance isn't recorded yet */
  async function markAllAttended () {
    const ids = rows.value.filter(r => r.status === 'registered' && r.attended === null).map(r => r.id)
    const { error } = await supabase.from('event_registrations').update({ attended: true }).in('id', ids)
    if (error) {
      notify.error(describeError(error))
      return
    }
    for (const r of rows.value) {
      if (ids.includes(r.id)) {
        r.attended = true
      }
    }
    notify.success(`${ids.length} als da markiert`)
  }

  /** closes or opens the registration by hand, or hands it back to the deadline ('auto') */
  async function setState (state: 'auto' | 'open' | 'closed') {
    if (state === 'closed' && !(await confirm({
      title: 'Anmeldung schließen',
      text: 'Niemand kann sich dann mehr anmelden. Du kannst sie wieder öffnen.',
      action: 'Schließen',
    }))) {
      return
    }
    const { error } = await supabase.rpc('set_registration_state', { event: props.event.id, state })
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success({ auto: 'Anmeldung schließt wieder nach der Frist', open: 'Anmeldung geöffnet', closed: 'Anmeldung geschlossen' }[state])
    emit('changed')
  }

  async function takeOver (r: RegistrationRow) {
    if (!(await confirm({
      title: `${r.first_name} ${r.last_name} als Mitglied übernehmen`,
      text: `${r.first_name} wird als Interessent:in angelegt, mit ${r.submission.contact_name} als erziehungsberechtigter Person im Haushalt. Geschwister aus derselben Anmeldung kommen in denselben Haushalt. Gibt es ${r.first_name} (gleicher Name und Geburtstag) schon, wird die Anmeldung damit verknüpft – auch frühere Anmeldungen.`,
      action: 'Übernehmen',
    }))) {
      return
    }
    // through sms-api: it moves diet and allergies into the new member's health data (they are encrypted for the registration, #12)
    try {
      const { person } = await api<{ person: string }>(`/sensitive/registrations/${r.id}/to-member`, { method: 'POST' })
      r.person_id = person
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
      return
    }
    notify.success(`${r.first_name} ist jetzt in der Mitgliederverwaltung`)
  }

  async function remove (r: RegistrationRow) {
    if (!(await confirm({ title: `Anmeldung von ${r.first_name} ${r.last_name} löschen`, text: 'Statt zu löschen kannst du den Status auch auf „Abgemeldet“ setzen.' }))) {
      return
    }
    const { error } = await supabase.from('event_registrations').delete().eq('id', r.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    rows.value = rows.value.filter(x => x.id !== r.id)
    notify.success('Gelöscht')
  }

  async function cancel (r: RegistrationRow) {
    if (!(await confirm({ title: `${r.first_name} abmelden`, action: 'Abmelden' }))) {
      return
    }
    const { error, count } = await supabase.from('event_registrations').delete({ count: 'exact' }).eq('id', r.id)
    if (error || !count) {
      notify.error(error ? describeError(error) : 'Abmelden geht nicht mehr.')
      return
    }
    rows.value = rows.value.filter(x => x.id !== r.id)
    notify.success(`${r.first_name} ist abgemeldet`)
  }

  function exportCsv () {
    logSensitiveExport(props.event.organization_id, ['health'], { purpose: `Anmeldungen: ${props.event.title}`, rows: shown.value.length, format: 'csv' })
      .catch(() => {})
    const name = props.event.title.replace(/[^\wäöüß-]+/gi, '-').toLowerCase()
    download(`anmeldungen-${name}.csv`, registrationsCsv(shown.value, fields.value))
  }

  // live: new registrations show up without reloading
  const channel = supabase.channel(`registrations-${props.event.id}`)
  onMounted(() => {
    load()
    loadDebits()
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'event_registrations', filter: `event_id=eq.${props.event.id}` }, () => load())
      .subscribe()
  })
  onUnmounted(() => {
    supabase.removeChannel(channel)
  })
</script>

<style scoped>
.signature-img {
  display: block;
  width: 100%;
  background: #fff;
  border: 1px solid rgb(var(--v-theme-on-surface) / 20%);
  border-radius: 8px;
}

.link-row {
  display: flex;
  align-items: center;
  gap: 4px;
  max-width: 560px;
}
</style>
