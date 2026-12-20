<template>
  <v-menu>
    <template #activator="{ props: activator }">
      <v-btn
        v-bind="activator"
        :disabled="rows.length === 0 || columns.length === 0"
        :loading="exporting"
        prepend-icon="mdi-download"
        variant="tonal"
      >
        Export
      </v-btn>
    </template>

    <v-list density="compact" max-width="340">
      <v-list-item v-if="sections.length > 0" class="text-body-small text-warning" prepend-icon="mdi-shield-alert-outline">
        Enthält Gesundheits- oder Bankdaten: nur für den Zweck verwenden, nicht weitergeben, danach löschen. Der Export wird protokolliert.
      </v-list-item>

      <v-list-item prepend-icon="mdi-file-pdf-box" title="PDF" @click="run('pdf')" />
      <v-list-item prepend-icon="mdi-microsoft-excel" title="Excel (.xlsx)" @click="run('xlsx')" />
      <v-list-item prepend-icon="mdi-file-delimited-outline" title="CSV" @click="run('csv')" />
    </v-list>
  </v-menu>
</template>

<script lang="ts" setup>
  // Export of the shown rows and columns as PDF, Excel or CSV; exports with health or bank data are logged.
  import type { ColumnDef, ListRow } from '@/utils/lists'
  import type { SensitiveSection } from '@/utils/sensitive'
  import { ref } from 'vue'
  import { useNotify } from '@/composables/notify'
  import { useSessionStore } from '@/stores/session'
  import { exportCsv, exportPdf, exportXlsx } from '@/utils/listExport'
  import { logSensitiveExport } from '@/utils/sensitive'

  const props = defineProps<{ name: string, columns: ColumnDef[], rows: ListRow[], sections: SensitiveSection[], subtitle?: string }>()
  const session = useSessionStore()
  const notify = useNotify()
  const exporting = ref(false)

  async function run (kind: 'pdf' | 'xlsx' | 'csv') {
    exporting.value = true
    try {
      await logSensitiveExport(session.org!.id, props.sections, { purpose: props.name, rows: props.rows.length, format: kind })
      if (kind === 'csv') {
        exportCsv(props.name, props.columns, props.rows)
      } else if (kind === 'xlsx') {
        await exportXlsx(props.name, props.columns, props.rows)
      } else {
        await exportPdf(props.name, props.columns, props.rows, props.subtitle ?? 'Alle Mitglieder')
      }
    } catch (error) {
      console.error(error)
      notify.error('Export fehlgeschlagen')
    } finally {
      exporting.value = false
    }
  }
</script>
