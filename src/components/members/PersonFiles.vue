<template>
  <v-card v-if="session.can('documents.read')" data-test="person-files" variant="flat">
    <v-card-item subtitle="Verschlüsselt, Abrufe protokolliert" title="Dateien">
      <template v-if="canWrite" #append>
        <v-btn
          data-test="file-upload"
          prepend-icon="mdi-upload"
          size="small"
          variant="tonal"
          @click="openUpload"
        >Hochladen</v-btn>
      </template>
    </v-card-item>

    <v-card-text v-if="!loading && files.length === 0" class="text-medium-emphasis pt-0">Noch keine Dateien.</v-card-text>

    <v-list v-else lines="two">
      <v-list-item
        v-for="f in files"
        :key="f.id"
        :data-test="`file-${f.name}`"
        :subtitle="`${f.tag} · ${formatSize(f.size)} · ${formatDate(f.created_at)}`"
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
            v-if="canWrite"
            aria-label="Löschen"
            icon="mdi-delete-outline"
            size="small"
            variant="text"
            @click="remove(f)"
          />
        </template>
      </v-list-item>
    </v-list>

    <FormDialog
      v-model="uploading"
      :max-width="480"
      :on-submit="upload"
      submit-text="Hochladen"
      title="Datei hochladen"
    >
      <v-file-input
        v-model="draft.file"
        accept="application/pdf,image/jpeg,image/png,image/webp"
        data-test="file-input"
        hint="PDF oder Bild, bis 10 MB"
        label="Datei"
        persistent-hint
        :rules="[(v: File | File[] | null) => !!v || 'Bitte eine Datei wählen']"
        @update:model-value="suggestName"
      />

      <v-select
        v-model="draft.tag"
        class="mt-3"
        data-test="file-tag"
        item-title="name"
        item-value="id"
        :items="tags"
        label="Tag"
        :rules="[(v: string) => !!v || 'Bitte einen Tag wählen']"
      />

      <v-text-field
        v-model="draft.name"
        class="mt-1"
        data-test="file-name"
        label="Name"
        :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']"
      />
    </FormDialog>
  </v-card>
</template>

<script lang="ts" setup>
  // Files of a member (#141), e.g. the signed photo consent or a police certificate: uploaded, viewed and deleted through sms-api, which
  // keeps them encrypted. Shown to roles with documents.read; documents.write uploads and deletes.
  import { computed, onMounted, reactive, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, apiDownload, ApiError, apiUpload, apiView } from '@/utils/api'
  import { formatDate } from '@/utils/format'
  import { formatSize } from '@/utils/storage'

  interface FileRow { id: string, name: string, mime_type: string, size: number, created_at: string, tag: string }

  const props = defineProps<{ personId: string }>()
  const session = useSessionStore()
  const notify = useNotify()
  const files = ref<FileRow[]>([])
  const tags = ref<Array<{ id: string, name: string }>>([])
  const loading = ref(true)
  const uploading = ref(false)
  const draft = reactive<{ file: File | File[] | null, tag: string, name: string }>({ file: null, tag: '', name: '' })
  const canWrite = computed(() => session.can('documents.write'))

  async function load () {
    const [rows, t] = await Promise.all([
      supabase.from('person_files').select('id, name, mime_type, size, created_at, file_tags(name)').eq('person_id', props.personId).order('created_at', { ascending: false }),
      supabase.from('file_tags').select('id, name').eq('organization_id', session.org!.id).order('position'),
    ])
    loading.value = false
    if (rows.error) {
      notify.error(describeError(rows.error))
      return
    }
    files.value = (rows.data ?? []).map(r => ({ ...r, tag: (r.file_tags as unknown as { name: string } | null)?.name ?? '' })) as FileRow[]
    tags.value = (t.data ?? []) as Array<{ id: string, name: string }>
  }

  const picked = () => (Array.isArray(draft.file) ? draft.file[0] : draft.file) ?? null

  function openUpload () {
    Object.assign(draft, { file: null, tag: tags.value[0]?.id ?? '', name: '' })
    uploading.value = true
  }

  function suggestName () {
    const file = picked()
    if (file && !draft.name) {
      draft.name = file.name.replace(/\.[^.]+$/, '')
    }
  }

  async function upload (): Promise<boolean> {
    const file = picked()
    if (!file) {
      return false
    }
    try {
      await apiUpload(`/documents/persons/${props.personId}?tag=${draft.tag}&name=${encodeURIComponent(draft.name.trim())}`, file)
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Hochladen fehlgeschlagen.')
      return false
    }
    notify.success('Datei gespeichert')
    await load()
    return true
  }

  async function view (f: FileRow) {
    try {
      await apiView(`/documents/${f.id}?inline=1`)
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Öffnen fehlgeschlagen.')
    }
  }

  async function download (f: FileRow) {
    try {
      await apiDownload(`/documents/${f.id}`, f.name)
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Herunterladen fehlgeschlagen.')
    }
  }

  async function remove (f: FileRow) {
    if (!await confirm({ title: 'Datei löschen?', text: `„${f.name}“ wird endgültig gelöscht.`, action: 'Löschen' })) {
      return
    }
    try {
      await api(`/documents/${f.id}`, { method: 'DELETE' })
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Löschen fehlgeschlagen.')
      return
    }
    notify.success('Datei gelöscht')
    await load()
  }

  onMounted(load)
</script>
