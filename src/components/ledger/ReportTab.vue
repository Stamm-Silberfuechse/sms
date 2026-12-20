<template>
  <div>
    <v-card class="mb-4" variant="flat">
      <div class="pa-4 d-flex flex-wrap align-center ga-3">
        <v-select
          v-model="year"
          class="year-select"
          data-test="report-year"
          density="compact"
          hide-details
          :items="years"
          label="Jahr"
        />

        <v-chip
          v-if="report"
          :color="report.closed ? 'success' : 'warning'"
          size="small"
          variant="tonal"
        >{{ report.closed ? 'Jahr abgeschlossen' : 'Jahr noch offen' }}</v-chip>

        <v-spacer />

        <v-btn
          color="primary"
          data-test="report-pdf"
          :loading="busy === 'pdf'"
          prepend-icon="mdi-file-pdf-box"
          variant="flat"
          @click="download('pdf')"
        >Kassenbericht (PDF)</v-btn>

        <v-btn
          data-test="report-xlsx"
          :disabled="!report"
          prepend-icon="mdi-file-excel-outline"
          variant="tonal"
          @click="report && exportReportXlsx(report)"
        >Excel</v-btn>

        <v-btn
          data-test="report-csv"
          :disabled="!report"
          prepend-icon="mdi-file-delimited-outline"
          variant="tonal"
          @click="report && exportReportCsv(report)"
        >Buchungsliste (CSV)</v-btn>

        <v-btn
          data-test="report-archive"
          :loading="busy === 'zip'"
          prepend-icon="mdi-archive-outline"
          variant="tonal"
          @click="download('zip')"
        >Archiv (ZIP)</v-btn>
      </div>

      <p class="px-4 pb-4 text-body-small text-medium-emphasis mb-0">
        Der Bericht enthält Gesamtübersicht, Konten, Entwicklung, Aktionen und Fahrten, Kategorien, Stufen, Haushaltsplan, Vorjahresvergleich, Kassenstürze, offene Punkte,
        die Buchungsliste mit Belegverzeichnis und Felder für die Kassenprüfung. Das Archiv ergänzt Belege und Kontoauszüge des Jahres; es ist für die Aufbewahrung
        von zehn Jahren gedacht, am besten nach dem Jahresabschluss.
      </p>
    </v-card>

    <v-progress-linear v-if="loading" indeterminate />

    <template v-else-if="report">
      <v-alert
        v-if="warnings.length > 0"
        class="mb-4"
        data-test="report-warnings"
        density="compact"
        type="warning"
        variant="tonal"
      >Vor dem Abschluss noch offen: {{ warnings.join(' · ') }}</v-alert>

      <v-row data-test="report-summary">
        <v-col
          v-for="c in cards"
          :key="c.title"
          cols="6"
          md="3"
        >
          <v-card variant="flat">
            <v-card-item :subtitle="c.title">
              <template #title><span class="text-headline-small" :class="c.class">{{ formatCents(c.value) }}</span></template>
            </v-card-item>

            <v-card-text v-if="c.prev !== null" class="pt-0 text-body-small text-medium-emphasis">Vorjahr {{ formatCents(c.prev) }}</v-card-text>
          </v-card>
        </v-col>
      </v-row>
    </template>
  </div>
</template>

<script lang="ts" setup>
  // The annual cash report: a short preview and the downloads (PDF, Excel, CSV of the bookings, archive of the year with receipts and statements).
  import { computed, onMounted, ref, watch } from 'vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { apiDownload, ApiError } from '@/utils/api'
  import { exportReportCsv, exportReportXlsx, type Report } from '@/utils/ledgerReport'
  import { formatCents } from '@/utils/money'

  const session = useSessionStore()
  const notify = useNotify()
  const now = new Date().getFullYear()
  const year = ref(now)
  const years = Array.from({ length: 8 }, (_, i) => now - i)
  const report = ref<Report | null>(null)
  const loading = ref(true)
  const busy = ref('')

  async function load () {
    loading.value = true
    const { data, error } = await supabase.rpc('ledger_report', { org: session.org!.id, y: year.value })
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    report.value = data as Report
  }
  onMounted(load)
  watch(year, load)

  const cards = computed(() => {
    const s = report.value!.summary
    return [
      { title: 'Anfangsbestand', value: Number(s.start_cents) + Number(s.opened_cents), prev: null, class: '' },
      { title: 'Einnahmen', value: Number(s.income_cents), prev: Number(s.prev_income_cents), class: 'text-success' },
      { title: 'Ausgaben', value: Number(s.expense_cents), prev: Number(s.prev_expense_cents), class: 'text-error' },
      { title: 'Endbestand', value: Number(s.end_cents), prev: Number(s.prev_end_cents), class: '' },
    ]
  })

  const warnings = computed(() => {
    const o = report.value?.open
    if (!o) {
      return []
    }
    return [
      o.no_receipt > 0 && `${o.no_receipt} Buchungen ohne Beleg`,
      o.drafts > 0 && `${o.drafts} Entwürfe`,
      o.pending > 0 && `${o.pending} Buchungen warten auf Freigabe`,
      o.statements_unreviewed > 0 && `${o.statements_unreviewed} Kontoauszüge nicht geprüft`,
    ].filter(Boolean) as string[]
  })

  async function download (format: 'pdf' | 'zip') {
    busy.value = format
    try {
      await apiDownload(`/ledger/report?org=${session.org!.id}&year=${year.value}&format=${format}`, format === 'zip' ? `Kassenarchiv_${year.value}.zip` : `Kassenbericht_${year.value}.pdf`)
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Der Export ist fehlgeschlagen.')
    } finally {
      busy.value = ''
    }
  }
</script>

<style scoped>
.year-select {
  max-width: 140px;
}
</style>
