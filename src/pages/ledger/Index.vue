<template>
  <v-container max-width="1400">
    <PageTitle title="Kassenbuch" />

    <v-tabs v-model="tab" class="mb-4" color="primary">
      <v-tab v-if="ledger" prepend-icon="mdi-clipboard-check-outline" value="open">
        Offene Punkte
        <v-badge
          v-if="total > 0"
          class="ml-3"
          color="warning"
          :content="total"
          inline
        />
      </v-tab>

      <v-tab v-if="ledger" prepend-icon="mdi-format-list-bulleted" value="entries">Buchungen</v-tab>
      <v-tab v-if="ledger" prepend-icon="mdi-bank-outline" value="accounts">Konten</v-tab>
      <v-tab v-if="ledger" prepend-icon="mdi-shape-outline" value="categories">Kategorien</v-tab>
      <v-tab v-if="ledger" prepend-icon="mdi-flag-outline" value="actions">Aktionen & Fahrten</v-tab>
      <v-tab v-if="ledger && fees" prepend-icon="mdi-account-cash-outline" value="dues">Beiträge & Gebühren</v-tab>
      <v-tab v-if="ledger" prepend-icon="mdi-cash-refund" value="claims">Erstattungen</v-tab>
      <v-tab v-if="ledger" prepend-icon="mdi-chart-box-outline" value="budget">Haushaltsplan</v-tab>
      <v-tab v-if="ledger" prepend-icon="mdi-calendar-sync-outline" value="templates">Vorlagen</v-tab>
      <v-tab v-if="ledger" prepend-icon="mdi-file-document-multiple-outline" value="statements">Kontoauszüge</v-tab>
      <v-tab v-if="ledger" prepend-icon="mdi-cash-check" value="counts">Kassensturz</v-tab>
      <v-tab v-if="ledger" prepend-icon="mdi-lock-outline" value="years">Jahresabschluss</v-tab>
      <v-tab v-if="ledger" prepend-icon="mdi-file-chart-outline" value="report">Kassenbericht</v-tab>
      <v-tab v-if="fees" prepend-icon="mdi-cash-multiple" value="fees">Beitragsjahre</v-tab>
      <v-tab v-if="fees" prepend-icon="mdi-bank-transfer-in" value="runs">Lastschriften</v-tab>
      <v-tab v-if="fees" prepend-icon="mdi-cog-outline" value="sepa">SEPA-Einstellungen</v-tab>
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
    <CashCountsTab v-else-if="tab === 'counts'" />
    <YearsTab v-else-if="tab === 'years'" />
    <ReportTab v-else-if="tab === 'report'" />
    <FeeTable v-else-if="tab === 'fees'" />
    <SepaRuns v-else-if="tab === 'runs'" />
    <CreditorSettings v-else />
  </v-container>
</template>

<script lang="ts" setup>
  // The cash book (ledger.read / ledger.write): bookings, accounts, categories, actions and trips, and since #332 the fees and SEPA
  // pages of the former Finanzen (fees.read / fees.write). Everyone sees the tabs of the rights they have.
  import { computed, onMounted, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import CreditorSettings from '@/components/finance/CreditorSettings.vue'
  import FeeTable from '@/components/finance/FeeTable.vue'
  import SepaRuns from '@/components/finance/SepaRuns.vue'
  import AccountsTab from '@/components/ledger/AccountsTab.vue'
  import ActionsTab from '@/components/ledger/ActionsTab.vue'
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
  const home = () => ledger.value ? 'open' : 'fees'
  const feeTabs = new Set(['fees', 'runs', 'sepa'])
  // an address with a tab the login may not open falls back to the first one
  const pick = (t: unknown) => typeof t === 'string' && (feeTabs.has(t) ? fees.value : ledger.value) ? t : home()
  const tab = ref(pick(route.query.tab))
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
