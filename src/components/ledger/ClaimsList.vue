<template>
  <v-card variant="flat">
    <div class="pa-4 d-flex flex-wrap align-center ga-3">
      <FilterChips
        v-if="!mine"
        v-model="filter"
        :items="[{ title: 'Offen', value: 'open' }, { title: 'Alle', value: 'all' }]"
        mandatory
      />

      <p v-else class="text-body-medium text-medium-emphasis mb-0">Deine eingereichten Auslagen und wie weit sie sind.</p>
      <v-spacer />

      <v-btn
        v-if="session.can('ledger.write') || canSubmit"
        color="primary"
        data-test="new-claim"
        prepend-icon="mdi-plus"
        variant="flat"
        @click="form?.show()"
      >Auslage einreichen</v-btn>
    </div>

    <v-data-table
      density="comfortable"
      :headers="headers"
      hover
      :items="shown"
      :loading="loading"
      loading-text="Lädt …"
      no-data-text="Keine Auslagen"
      :sort-by="[{ key: 'created_at', order: 'desc' }]"
      @click:row="(_: Event, { item }: { item: LedgerClaim }) => detail?.show(item)"
    >
      <template #[`item.created_at`]="{ item }">{{ formatDate(item.created_at) }}</template>
      <template #[`item.amount_cents`]="{ item }">{{ formatCents(item.amount_cents) }}</template>

      <template #[`item.status`]="{ item }">
        <v-chip :color="CLAIM_STATUS[item.status].color" size="small" variant="tonal">{{ CLAIM_STATUS[item.status].title }}</v-chip>
      </template>

      <template #[`item.files`]="{ item }">
        <v-icon :color="(item.ledger_receipts?.length ?? 0) === 0 && item.status !== 'paid' ? 'warning' : undefined" icon="mdi-paperclip" size="small" /> {{ item.ledger_receipts?.length ?? 0 }}
      </template>
    </v-data-table>

    <ClaimDialog ref="form" @saved="load" />
    <ClaimDetailDialog ref="detail" @changed="load" />
  </v-card>
</template>

<script lang="ts" setup>
  import type { LedgerClaim } from '@/types/db'
  // The claims for reimbursement: all of them (treasury tab) or only the own ones (page "Auslagen").
  import { computed, onMounted, ref } from 'vue'
  import ClaimDetailDialog from '@/components/ledger/ClaimDetailDialog.vue'
  import ClaimDialog from '@/components/ledger/ClaimDialog.vue'
  import FilterChips from '@/components/ui/FilterChips.vue'
  import { supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { formatDate } from '@/utils/format'
  import { CLAIM_STATUS } from '@/utils/ledgerClaims'
  import { formatCents } from '@/utils/money'

  const props = defineProps<{ mine?: boolean }>()
  const session = useSessionStore()
  const headers = computed(() => [
    { title: 'Eingereicht', key: 'created_at' },
    ...(props.mine ? [] : [{ title: 'Von', key: 'claimant_name' }]),
    { title: 'Wofür', key: 'title' },
    { title: 'Betrag', key: 'amount_cents', align: 'end' as const },
    { title: 'Belege', key: 'files', sortable: false },
    { title: 'Status', key: 'status' },
  ])
  const items = ref<LedgerClaim[]>([])
  const loading = ref(true)
  const filter = ref('open')
  const form = ref<InstanceType<typeof ClaimDialog>>()
  const detail = ref<InstanceType<typeof ClaimDetailDialog>>()
  const canSubmit = computed(() => session.can('ledger.submit') || session.isLeader)
  const shown = computed(() => items.value.filter(c => props.mine || filter.value === 'all' || ['submitted', 'checked', 'approved'].includes(c.status)))

  async function load () {
    let query = supabase.from('ledger_claims').select('*, ledger_receipts(id)').eq('organization_id', session.org!.id).order('created_at', { ascending: false }).limit(1000)
    if (props.mine) {
      query = query.eq('created_by', session.accountId)
    }
    const { data } = await query
    items.value = ((data ?? []) as LedgerClaim[]).map(c => ({ ...c, amount_cents: Number(c.amount_cents) }))
    loading.value = false
  }
  onMounted(load)
</script>
