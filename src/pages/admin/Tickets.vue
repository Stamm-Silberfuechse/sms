<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'admin' }" title="Tickets" />

    <v-card variant="flat">
      <div class="d-flex flex-wrap align-center ga-3 pa-4">
        <SearchField v-model="query" data-test="ticket-search" placeholder="Tickets suchen" />

        <FilterChips v-model="statusFilter" :items="STATUS_FILTERS" mandatory />
      </div>

      <v-data-table
        data-test="ticket-table"
        density="comfortable"
        :headers="headers"
        :items="shown"
        :items-per-page="50"
        :loading="loading"
        loading-text="Lädt …"
        :no-data-text="query || statusFilter !== 'all' ? 'Keine Tickets passen zur Suche.' : 'Noch keine Tickets.'"
        :sort-by="[{ key: 'created_at', order: 'desc' }]"
      >
        <template #[`item.created_at`]="{ item }">
          <span class="text-no-wrap">{{ format(parseISO(item.created_at), 'dd.MM.yyyy HH:mm') }}</span>
        </template>

        <template #[`item.kind`]="{ item }">
          <v-chip :prepend-icon="kindIcon(item.kind)" size="small" variant="tonal">{{ kindTitle(item.kind) }}</v-chip>
        </template>

        <template #[`item.message`]="{ item }">
          <div class="message py-2">{{ item.message }}</div>
          <div v-if="item.answer" class="text-body-small text-success mb-1">Antwort{{ item.notified_at ? ' (benachrichtigt)' : '' }}: {{ item.answer }}</div>
          <div v-if="item.note" class="text-body-small text-primary mb-2">Notiz: {{ item.note }}</div>
        </template>

        <template #[`item.page_url`]="{ item }">
          <router-link v-if="isOwnPage(item.page_url)" :to="pagePath(item.page_url)">{{ pagePath(item.page_url) }}</router-link>
          <a v-else-if="item.page_url" :href="item.page_url" rel="noopener" target="_blank">{{ item.page_url }}</a>
        </template>

        <template #[`item.status`]="{ item }">
          <v-chip :color="statusColor(item.status)" size="small" variant="tonal">{{ statusTitle(item.status) }}</v-chip>
        </template>

        <template #[`item.actions`]="{ item }">
          <div class="d-flex justify-end text-no-wrap">
            <v-btn
              v-if="session.can('tickets.write')"
              aria-label="Ticket bearbeiten"
              icon="mdi-pencil-outline"
              size="small"
              variant="text"
              @click="edit(item)"
            />

            <v-btn
              v-if="session.can('tickets.write')"
              aria-label="Ticket löschen"
              icon="mdi-delete-outline"
              size="small"
              variant="text"
              @click="remove(item)"
            />
          </div>
        </template>
      </v-data-table>
    </v-card>

    <v-dialog v-model="editOpen" max-width="520">
      <v-card v-if="editing" data-test="ticket-dialog" title="Ticket bearbeiten">
        <v-card-text class="d-flex flex-column ga-4">
          <p class="message mb-0">{{ editing.message }}</p>

          <v-select
            v-model="draftStatus"
            data-test="ticket-status"
            hide-details
            item-title="title"
            item-value="value"
            :items="TICKET_STATUSES"
            label="Status"
          />

          <v-textarea
            v-model="draftAnswer"
            auto-grow
            data-test="ticket-answer"
            hint="Das sieht, wer das Ticket gemeldet hat (Mein Konto → Mein Feedback)."
            label="Antwort an die Melderin oder den Melder"
            maxlength="4000"
            persistent-hint
            rows="3"
          />

          <v-textarea
            v-model="draftNote"
            auto-grow
            data-test="ticket-note"
            hide-details
            label="Interne Notiz"
            maxlength="4000"
            rows="3"
          />
        </v-card-text>

        <v-card-actions>
          <v-spacer />
          <v-btn @click="editOpen = false">Abbrechen</v-btn>
          <v-btn data-test="ticket-save" @click="save(false)">Speichern</v-btn>

          <v-btn
            color="primary"
            data-test="ticket-save-notify"
            :disabled="editing.created_by === session.me?.account_id"
            variant="flat"
            @click="save(true)"
          >Speichern und benachrichtigen</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-container>
</template>

<script lang="ts" setup>
  // Feedback tickets of all logins (#268), for the developer role (tickets.read; tickets.write changes status and note).
  import type { Ticket, TicketStatus } from '@/types/db'
  import { format, parseISO } from 'date-fns'
  import { computed, onMounted, ref } from 'vue'
  import PageTitle from '@/components/PageTitle.vue'
  import FilterChips from '@/components/ui/FilterChips.vue'
  import SearchField from '@/components/ui/SearchField.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api } from '@/utils/api'
  import { matchesQuery } from '@/utils/search'
  import { kindIcon, kindTitle, pagePath, statusColor, statusTitle, TICKET_STATUSES } from '@/utils/tickets'

  const STATUS_FILTERS = [{ title: 'Alle', value: 'all' }, { title: 'Offen', value: 'offen' }, { title: 'In Arbeit', value: 'in_arbeit' }, { title: 'Erledigt', value: 'erledigt' }, { title: 'Abgelehnt', value: 'abgelehnt' }]

  const session = useSessionStore()
  const notify = useNotify()
  const all = ref<Ticket[]>([])
  const loading = ref(true)
  const query = ref('')
  const statusFilter = ref('all')
  const editOpen = ref(false)
  const editing = ref<Ticket | null>(null)
  const draftStatus = ref<TicketStatus>('offen')
  const draftNote = ref('')
  const draftAnswer = ref('')

  const headers = [
    { title: 'Eingegangen', key: 'created_at' },
    { title: 'Art', key: 'kind' },
    { title: 'Von', key: 'reporter_name' },
    { title: 'Ticket', key: 'message', minWidth: '280px' },
    { title: 'Seite', key: 'page_url' },
    { title: 'Version', key: 'app_version' },
    { title: 'Status', key: 'status' },
    { title: '', key: 'actions', sortable: false, align: 'end' as const },
  ]

  function isOwnPage (url: string) {
    try {
      return new URL(url).origin === window.location.origin
    } catch {
      return false
    }
  }

  const shown = computed(() => all.value
    .filter(t => statusFilter.value === 'all' || t.status === statusFilter.value)
    .filter(t => matchesQuery(query.value, [t.message, t.note, t.reporter_name, t.page_url, kindTitle(t.kind)])))

  async function load () {
    const { data, error } = await supabase.from('tickets')
      .select('*')
      .eq('organization_id', session.org!.id)
      .order('created_at', { ascending: false })
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    all.value = data as Ticket[]
  }

  function edit (t: Ticket) {
    editing.value = t
    draftStatus.value = t.status
    draftNote.value = t.note
    draftAnswer.value = t.answer
    editOpen.value = true
  }

  async function save (tell: boolean) {
    const t = editing.value!
    const answer = draftAnswer.value.trim()
    const { error } = await supabase.from('tickets').update({
      status: draftStatus.value,
      note: draftNote.value,
      answer,
      answered_at: answer && answer !== t.answer ? new Date().toISOString() : t.answered_at,
    }).eq('id', t.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    editOpen.value = false
    if (tell) {
      try {
        const r = await api<{ sent: number }>(`/tickets/${t.id}/notify?org=${session.org!.id}`, { method: 'POST' })
        notify.success(r.sent > 0 ? 'Gespeichert, die Melderin oder der Melder ist benachrichtigt' : 'Gespeichert. Es ist kein Gerät für Push angemeldet, die Antwort steht in Mein Konto.')
      } catch (error) {
        notify.error(error instanceof Error ? error.message : 'Benachrichtigung fehlgeschlagen')
      }
    } else {
      notify.success('Gespeichert')
    }
    await load()
  }

  async function remove (t: Ticket) {
    if (!(await confirm({ title: 'Ticket löschen', text: 'Das Ticket verschwindet für alle.' }))) {
      return
    }
    const { error } = await supabase.from('tickets').delete().eq('id', t.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    await load()
  }

  onMounted(load)
</script>

<style scoped>
.message {
  max-width: 560px;
  white-space: pre-wrap;
}
</style>
