<template>
  <div>
    <div class="d-flex flex-wrap ga-2 mb-4">
      <v-btn
        :loading="thumbing"
        prepend-icon="mdi-image-size-select-actual"
        variant="tonal"
        @click="makeThumbnails"
      >
        Fehlende Vorschaubilder erzeugen
      </v-btn>

      <v-btn
        :disabled="removable === 0"
        :loading="cleaning"
        prepend-icon="mdi-broom"
        variant="tonal"
        @click="cleanup"
      >
        Verwaiste Dateien entfernen
      </v-btn>
    </div>

    <v-alert class="mb-4" density="compact" type="info" variant="tonal">
      Verwaiste Dateien gehören zu keinem Eintrag mehr (z. B. abgebrochene Uploads). Entfernt werden nur solche, die älter als einen Tag sind.
    </v-alert>

    <v-row>
      <v-col cols="12" lg="4" md="6">
        <v-card variant="flat">
          <v-card-item>
            <v-card-subtitle>Speicher insgesamt</v-card-subtitle>
            <v-card-title class="text-display-medium font-Quicksand text-primary">{{ formatSize(totalBytes) }}</v-card-title>
          </v-card-item>

          <v-card-text>
            {{ totalFiles }} Dateien<template v-if="totalCopies > 0"> + {{ totalCopies }} Vorschaubilder ({{ formatSize(totalCopyBytes) }})</template>

            <div class="text-medium-emphasis text-body-small mt-1">
              <v-icon icon="mdi-server-outline" size="small" /> Gespeichert: {{ backendName }}
              <router-link :to="{ name: 'admin-organization', query: { tab: 'storage' } }">ändern</router-link>
            </div>
          </v-card-text>
        </v-card>
      </v-col>

      <v-col
        v-for="b in buckets"
        :key="b.bucket"
        cols="12"
        lg="4"
        md="6"
      >
        <v-card variant="flat">
          <v-card-item :prepend-icon="BUCKETS[b.bucket]?.icon ?? 'mdi-folder-outline'">
            <v-card-title>{{ BUCKETS[b.bucket]?.name ?? b.bucket }}</v-card-title>

            <v-card-subtitle>
              {{ b.files }} Dateien · {{ formatSize(Number(b.bytes) + Number(b.copy_bytes)) }}<template v-if="b.copies > 0"> (davon {{ b.copies }} Vorschaubilder {{ formatSize(b.copy_bytes) }})</template>
            </v-card-subtitle>
          </v-card-item>

          <v-card-text>
            <v-progress-linear color="primary" height="8" :model-value="totalBytes ? ((Number(b.bytes) + Number(b.copy_bytes)) / totalBytes) * 100 : 0" rounded />

            <p v-if="b.orphans > 0" class="mt-3 text-body-medium">
              <v-icon color="warning" icon="mdi-alert-outline" size="small" /> {{ b.orphans }} verwaist ({{ formatSize(b.orphan_bytes) }})
            </p>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>

    <v-progress-linear v-if="loading" class="mt-4" color="primary" indeterminate />
  </div>
</template>

<script lang="ts" setup>
  import { computed, onMounted, ref } from 'vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'
  import { formatSize } from '@/utils/storage'

  interface Bucket { bucket: string, files: number, bytes: number, copies: number, copy_bytes: number, orphans: number, orphan_bytes: number, removable: number }

  const BUCKETS: Record<string, { name: string, icon: string }> = {
    'gallery': { name: 'Fotos', icon: 'mdi-image-multiple-outline' },
    'avatars': { name: 'Profilbilder', icon: 'mdi-account-circle-outline' },
    'events': { name: 'Termin-Anhänge', icon: 'mdi-paperclip' },
    'fundsachen': { name: 'Fundsachen', icon: 'mdi-tag-multiple-outline' },
    'mail-attachments': { name: 'Mail-Anhänge', icon: 'mdi-email-outline' },
  }

  const session = useSessionStore()
  const notify = useNotify()
  const buckets = ref<Bucket[]>([])
  const loading = ref(true)
  const cleaning = ref(false)

  const totalCopyBytes = computed(() => buckets.value.reduce((s, b) => s + Number(b.copy_bytes), 0))
  const totalBytes = computed(() => buckets.value.reduce((s, b) => s + Number(b.bytes), 0) + totalCopyBytes.value)
  const totalFiles = computed(() => buckets.value.reduce((s, b) => s + b.files, 0))
  const totalCopies = computed(() => buckets.value.reduce((s, b) => s + b.copies, 0))
  const backend = ref('file')
  const backendName = computed(() => ({ file: 'auf diesem Server', local: 'auf diesem Server', gdrive: 'Google Drive', s3: 'S3-Speicher', nextcloud: 'Nextcloud' }[backend.value] ?? backend.value))
  const removable = computed(() => buckets.value.reduce((s, b) => s + b.removable, 0))

  async function load () {
    loading.value = true
    const { data, error } = await supabase.rpc('storage_overview', { org: session.org!.id })
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    buckets.value = data as Bucket[]
  }

  const thumbing = ref(false)
  // uploads from before the smaller copies existed: the server makes them, 100 at a time
  async function makeThumbnails () {
    thumbing.value = true
    let created = 0
    let failed = 0
    try {
      for (let round = 0; round < 200; round++) {
        const res = await api<{ created: number, failed: number, remaining: number }>('/admin/storage/thumbnails', { method: 'POST', body: JSON.stringify({ org: session.org!.id }) })
        created += res.created
        failed += res.failed
        if (res.remaining === 0 || res.created === 0) {
          break
        }
      }
      notify.success(created === 0 && failed === 0 ? 'Alle Vorschaubilder sind da.' : `${created} Vorschaubilder erzeugt${failed ? `, ${failed} fehlgeschlagen` : ''}`)
      await load()
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
    } finally {
      thumbing.value = false
    }
  }

  async function cleanup () {
    if (!(await confirm({ title: `${removable.value} verwaiste Dateien entfernen?`, action: 'Entfernen' }))) {
      return
    }
    cleaning.value = true
    try {
      const res = await api<{ removed: number, bytes: number }>('/admin/storage/cleanup', { method: 'POST', body: JSON.stringify({ org: session.org!.id }) })
      notify.success(`${res.removed} Dateien entfernt (${formatSize(res.bytes)})`)
      await load()
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Aufräumen fehlgeschlagen')
    } finally {
      cleaning.value = false
    }
  }

  onMounted(async () => {
    backend.value = (await api<{ backend: string }>(`/admin/storage/info?org=${session.org!.id}`).catch(() => ({ backend: 'file' }))).backend
    await load()
  })
</script>
