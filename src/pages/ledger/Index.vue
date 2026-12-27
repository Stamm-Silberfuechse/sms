<template>
  <v-container max-width="1400">
    <PageTitle title="Kassenbuch" />

    <!-- eight areas instead of 17 tabs (#53); an area with several pages has a second row -->
    <v-tabs
      :class="pages.length > 1 ? 'mb-2' : 'mb-4'"
      color="primary"
      data-test="ledger-areas"
      :model-value="area"
      @update:model-value="openArea"
    >
      <v-tab
        v-for="a in areas"
        :key="a.value"
        :prepend-icon="a.icon"
        :value="a.value"
      >
        {{ a.title }}
        <v-badge
          v-if="a.value === 'open' && total > 0"
          class="ml-3"
          color="warning"
          :content="total"
          inline
        />
      </v-tab>
    </v-tabs>

    <v-tabs
      v-if="pages.length > 1"
      :key="area"
      v-model="tab"
      class="mb-4 ledger-pages"
      color="primary"
      data-test="ledger-pages"
      density="compact"
    >
      <v-tab v-for="p in pages" :key="p.value" class="text-none" :value="p.value">{{ p.title }}</v-tab>
    </v-tabs>

    <OpenPointsTab v-if="tab === 'open'" :counts="counts" :loading="loadingPoints" />
    <EntriesTab v-else-if="tab === 'entries'" />
    <AccountsTab v-else-if="tab === 'accounts'" />
    <CategoriesTab v-else-if="tab === 'categories'" />
    <ActionsTab v-else-if="tab === 'actions'" />
    <DuesTab v-else-if="tab === 'dues'" />
    <ClaimsList v-else-if="tab === 'claims'" />
    <BudgetTab v-else-if="tab === 'budget'" />
    <TemplatesTab v-else-if="tab === 'templates'" />
    <StatementsTab v-else-if="tab === 'statements'" />
    <BankImportTab v-else-if="tab === 'bank'" />
    <CashCountsTab v-else-if="tab === 'counts'" />
    <YearsTab v-else-if="tab === 'years'" />
    <ReportTab v-else-if="tab === 'report'" />
    <FeeTable v-else-if="tab === 'fees'" />
    <SepaRuns v-else-if="tab === 'runs'" />
  </v-container>
</template>

<script lang="ts" setup>
  // The cash book (ledger.read / ledger.write): bookings, accounts, categories, actions and trips, and since #332 the fees and SEPA
  // pages of the former Finanzen (fees.read / fees.write). Everyone sees the pages of the rights they have, grouped in areas (#53).
  import { computed, onMounted, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import FeeTable from '@/components/finance/FeeTable.vue'
  import SepaRuns from '@/components/finance/SepaRuns.vue'
  import AccountsTab from '@/components/ledger/AccountsTab.vue'
  import ActionsTab from '@/components/ledger/ActionsTab.vue'
  import BankImportTab from '@/components/ledger/BankImportTab.vue'
  import BudgetTab from '@/components/ledger/BudgetTab.vue'
  import CashCountsTab from '@/components/ledger/CashCountsTab.vue'
  import CategoriesTab from '@/components/ledger/CategoriesTab.vue'
  import ClaimsList from '@/components/ledger/ClaimsList.vue'
  import DuesTab from '@/components/ledger/DuesTab.vue'
  import EntriesTab from '@/components/ledger/EntriesTab.vue'
  import OpenPointsTab from '@/components/ledger/OpenPointsTab.vue'
  import ReportTab from '@/components/ledger/ReportTab.vue'
  import StatementsTab from '@/components/ledger/StatementsTab.vue'
  import TemplatesTab from '@/components/ledger/TemplatesTab.vue'
  import YearsTab from '@/components/ledger/YearsTab.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import { supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { openPoints, openTotal } from '@/utils/ledgerOpen'

  const route = useRoute()
  const router = useRouter()
  const session = useSessionStore()
  const ledger = computed(() => session.can('ledger.read'))
  const fees = computed(() => session.can('fees.read'))

  // the areas and their pages (#53); `value` of a page is what ?tab= says, so the addresses of the former tabs keep working
  const areas = computed(() => [
    { value: 'open', title: 'Offene Punkte', icon: 'mdi-clipboard-check-outline', pages: [{ value: 'open', title: 'Offene Punkte', show: ledger.value }] },
    {
      value: 'entries', title: 'Buchungen', icon: 'mdi-format-list-bulleted', pages: [
        { value: 'entries', title: 'Buchungen', show: ledger.value },
        { value: 'templates', title: 'Vorlagen', show: ledger.value },
        { value: 'categories', title: 'Kategorien', show: ledger.value },
      ],
    },
    {
      value: 'accounts', title: 'Konten', icon: 'mdi-bank-outline', pages: [
        { value: 'accounts', title: 'Konten', show: ledger.value },
        { value: 'statements', title: 'Kontoauszüge', show: ledger.value },
        { value: 'bank', title: 'Bankimport', show: ledger.value },
      ],
    },
    { value: 'actions', title: 'Aktionen & Fahrten', icon: 'mdi-flag-outline', pages: [{ value: 'actions', title: 'Aktionen & Fahrten', show: ledger.value }] },
    { value: 'claims', title: 'Erstattungen', icon: 'mdi-cash-refund', pages: [{ value: 'claims', title: 'Erstattungen', show: ledger.value }] },
    {
      value: 'fees', title: 'Beiträge', icon: 'mdi-account-cash-outline', pages: [
        { value: 'dues', title: 'Beiträge & Gebühren', show: ledger.value && fees.value },
        { value: 'fees', title: 'Beitragsjahre', show: fees.value },
        { value: 'runs', title: 'Lastschriften', show: fees.value },
      ],
    },
    { value: 'budget', title: 'Haushaltsplan', icon: 'mdi-chart-box-outline', pages: [{ value: 'budget', title: 'Haushaltsplan', show: ledger.value }] },
    {
      value: 'closing', title: 'Abschluss', icon: 'mdi-lock-outline', pages: [
        { value: 'counts', title: 'Kassensturz', show: ledger.value },
        { value: 'years', title: 'Jahresabschluss', show: ledger.value },
        { value: 'report', title: 'Kassenbericht', show: ledger.value },
      ],
    },
  ].map(a => ({ ...a, pages: a.pages.filter(p => p.show) })).filter(a => a.pages.length > 0))
  const home = () => ledger.value ? 'open' : 'fees'
  // former addresses: the SEPA settings are on the accounts now
  const MOVED: Record<string, string> = { sepa: 'accounts' }
  // an address with a page the login may not open falls back to the first one
  function pick (t: unknown) {
    const want = typeof t === 'string' ? (MOVED[t] ?? t) : ''
    return areas.value.some(a => a.pages.some(p => p.value === want)) ? want : home()
  }
  const tab = ref(pick(route.query.tab))
  const area = computed(() => areas.value.find(a => a.pages.some(p => p.value === tab.value))?.value ?? areas.value[0]?.value)
  const pages = computed(() => areas.value.find(a => a.value === area.value)?.pages ?? [])
  // an area opens on its first page
  function openArea (value: unknown) {
    const a = areas.value.find(x => x.value === value)
    if (a && a.value !== area.value) tab.value = a.pages[0]!.value
  }
  const counts = ref<Record<string, number | string> | null>(null)
  const loadingPoints = ref(true)
  const total = computed(() => openTotal(openPoints(counts.value)))

  async function loadPoints () {
    const { data } = await supabase.rpc('ledger_open_points', { org: session.org!.id })
    counts.value = (data ?? null) as Record<string, number | string> | null
    loadingPoints.value = false
  }

  // the tab follows the address (the cards of the dashboard link to a tab with a preset), and what is open is counted again at every change
  watch(() => route.query.tab, t => {
    tab.value = pick(t)
  })
  watch(tab, t => {
    if (route.query.tab !== t) {
      router.replace({ query: { tab: t === home() ? undefined : t } })
    }
    if (ledger.value) void loadPoints()
  })
  onMounted(() => {
    if (ledger.value) void loadPoints()
    else loadingPoints.value = false
  })
</script>
