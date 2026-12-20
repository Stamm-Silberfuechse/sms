<template>
  <v-dialog v-model="open" max-width="560" scrollable>
    <v-card data-test="receipts-dialog" rounded="lg">
      <v-card-item :subtitle="entry ? `${entry.text} · ${formatCents(signedCents(entry))}` : ''" title="Belege">
        <template #append>
          <v-btn aria-label="Schließen" icon="mdi-close" variant="text" @click="open = false" />
        </template>
      </v-card-item>

      <v-card-text>
        <v-progress-linear v-if="loading" indeterminate />
        <p v-else-if="files.length === 0" class="text-medium-emphasis">Noch kein Beleg angehängt.</p>

        <v-list v-else lines="two">
          <v-list-item
            v-for="f in files"
            :key="f.id"
            :data-test="`receipt-${f.name}`"
            :subtitle="`${formatSize(f.size)} · ${formatDate(f.created_at)}`"
            :title="f.name"
          >
            <template #prepend>
              <v-icon class="mr-2" color="primary" :icon="f.mime_type === 'application/pdf' ? 'mdi-file-pdf-box' : 'mdi-file-image-outline'" />
            </template>

            <template #append>
              <v-btn
                aria-label="Ansehen"
                icon="mdi-eye-outline"
                size="small"
                variant="text"
                @click="view(f)"
              />

              <v-btn
                aria-label="Herunterladen"
                icon="mdi-download-outline"
                size="small"
                variant="text"
                @click="download(f)"
              />

              <v-btn
                v-if="canDelete"
                aria-label="Beleg löschen"
                icon="mdi-delete-outline"
                size="small"
                variant="text"
                @click="remove(f)"
              />
            </template>
          </v-list-item>
        </v-list>

        <p v-if="entry && entry.status !== 'draft'" class="text-body-small text-medium-emphasis mt-2">
          Belege gebuchter Buchungen werden zehn Jahre aufbewahrt und können nicht gelöscht werden.
        </p>
      </v-card-text>

      <v-card-actions v-if="canWrite" class="px-4 pb-4 ga-2 flex-wrap">
        <v-btn
          color="primary"
          data-test="receipt-pick"
          :loading="busy"
          prepend-icon="mdi-upload"
          variant="flat"
          @click="picker?.click()"
        >Datei wählen</v-btn>

        <v-btn
          data-test="receipt-photo"
          :disabled="busy"
          prepend-icon="mdi-camera-outline"
          variant="tonal"
          @click="camera?.click()"
        >Foto aufnehmen</v-btn>

        <input
          ref="picker"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          class="d-none"
          data-test="receipt-input"
          multiple
          type="file"
          @change="pick"
        >

        <input
          ref="camera"
          accept="image/*"
          capture="environment"
          class="d-none"
          type="file"
          @change="pick"
        >
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
  import type { LedgerEntry } from '@/types/db'
  // The receipts of one booking: upload (file or a photo from the phone's camera), view, download; delete only while it is a draft.
  import { computed, ref } from 'vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, apiDownload, ApiError, apiUpload, apiView } from '@/utils/api'
  import { formatDate } from '@/utils/format'
  import { signedCents } from '@/utils/ledger'
  import { formatCents } from '@/utils/money'
  import { formatSize } from '@/utils/storage'

  interface FileRow { id: string, name: string, mime_type: string, size: number, created_at: string }

  const emit = defineEmits<{ changed: [] }>()
  const session = useSessionStore()
  const notify = useNotify()
  const open = ref(false)
  const entry = ref<LedgerEntry | null>(null)
  const files = ref<FileRow[]>([])
  const loading = ref(false)
  const busy = ref(false)
  const picker = ref<HTMLInputElement>()
  const camera = ref<HTMLInputElement>()
  const canWrite = computed(() => session.can('ledger.write'))
  const canDelete = computed(() => canWrite.value && entry.value?.status === 'draft')

  async function load () {
    loading.value = true
    const { data, error } = await supabase.from('ledger_receipts').select('id, name, mime_type, size, created_at').eq('entry_id', entry.value!.id).order('created_at')
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    files.value = (data ?? []) as FileRow[]
  }

  async function show (e: LedgerEntry) {
    entry.value = e
    files.value = []
    open.value = true
    await load()
  }
  defineExpose({ show })

  async function pick (event: Event) {
    const input = event.target as HTMLInputElement
    const list = [...(input.files ?? [])]
    input.value = ''
    busy.value = true
    for (const file of list) {
      try {
        await apiUpload(`/ledger/entries/${entry.value!.id}/receipts?name=${encodeURIComponent(file.name.replace(/\.[^.]+$/, ''))}`, file)
      } catch (error) {
        notify.error(error instanceof ApiError ? error.message : 'Hochladen fehlgeschlagen.')
      }
    }
    busy.value = false
    await load()
    emit('changed')
  }

  async function view (f: FileRow) {
    try {
      await apiView(`/ledger/receipts/${f.id}?inline=1`)
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Öffnen fehlgeschlagen.')
    }
  }

  async function download (f: FileRow) {
    try {
      await apiDownload(`/ledger/receipts/${f.id}`, f.name)
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Herunterladen fehlgeschlagen.')
    }
  }

  async function remove (f: FileRow) {
    if (!await confirm({ title: 'Beleg löschen?', text: `„${f.name}“ wird gelöscht.`, action: 'Löschen' })) {
      return
    }
    try {
      await api(`/ledger/receipts/${f.id}`, { method: 'DELETE' })
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Löschen fehlgeschlagen.')
      return
    }
    await load()
    emit('changed')
  }
</script>
