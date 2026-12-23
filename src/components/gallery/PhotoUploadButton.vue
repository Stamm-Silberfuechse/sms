<template>
  <v-btn
    color="primary"
    :loading="running"
    :prepend-icon="icon"
    :variant="variant"
    @click="input?.click()"
  >
    {{ label }}
    <template #loader>
      <span class="text-body-medium">{{ done }} / {{ total }}</span>
    </template>
  </v-btn>

  <v-btn
    v-if="videos"
    aria-label="Videos hochladen"
    class="ml-1"
    color="primary"
    :disabled="running"
    icon="mdi-video-plus-outline"
    :variant="variant === 'flat' ? 'tonal' : variant"
    @click="videoInput?.click()"
  />

  <input
    ref="videoInput"
    accept="video/mp4,video/quicktime,video/webm,.mp4,.m4v,.mov,.webm"
    class="d-none"
    data-test="video-input"
    multiple
    type="file"
    @change="picked"
  >

  <input
    ref="input"
    accept="image/*"
    class="d-none"
    multiple
    type="file"
    @change="picked"
  >

  <FormDialog
    v-model="asking"
    max-width="520"
    :on-submit="start"
    submit-text="Hochladen"
    :title="videoCount > 0 ? (videoCount === files.length ? 'Videos hochladen' : 'Fotos und Videos hochladen') : 'Fotos hochladen'"
  >
    <p class="mb-1">{{ summary }}</p>

    <v-alert
      v-if="withoutTime > 0"
      class="mb-3"
      density="compact"
      type="info"
      variant="tonal"
    >
      {{ withoutTime }} ohne Aufnahmezeit: es wird das Dateidatum genommen.
    </v-alert>

    <v-alert
      v-if="videoCount > 0"
      class="mb-3"
      density="compact"
      type="info"
      variant="tonal"
    >
      Videos werden unverändert hochgeladen (bis {{ maxMb }} MB). Bricht die Verbindung ab, geht es von selbst weiter;
      lass die Seite dafür offen. Wählst du dasselbe Video später noch einmal, wird der Rest hochgeladen.
    </v-alert>

    <v-alert
      v-if="tooLarge.length > 0"
      class="mb-3"
      density="compact"
      type="warning"
      variant="tonal"
    >
      Zu groß und nicht dabei: {{ tooLarge.join(', ') }}. Kürze das Video am Handy und lade es dann hoch.
    </v-alert>

    <v-autocomplete
      v-if="!outsider"
      v-model="photographer"
      clearable
      item-title="name"
      item-value="id"
      :items="people"
      :label="videoCount === files.length ? 'Wer hat die Videos gemacht?' : 'Wer hat die Fotos gemacht?'"
    />

    <v-text-field v-else v-model="photographerName" label="Fotograf*in (Name)" />

    <v-switch
      v-model="outsider"
      density="compact"
      hide-details
      label="Jemand außerhalb"
    />
  </FormDialog>

  <v-snackbar location="bottom" :model-value="running" timeout="-1">
    {{ status }} … {{ done }} von {{ total }}
    <v-progress-linear class="mt-2" color="primary" :model-value="total ? (progress / total) * 100 : 0" />

    <template v-if="videoBytes" #actions>
      <v-btn variant="text" @click="cancel">Abbrechen</v-btn>
    </template>
  </v-snackbar>
</template>

<script lang="ts" setup>
  import type { Gallery, GalleryPhoto } from '@/types/db'
  import { format } from 'date-fns'
  import { computed, onBeforeUnmount, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useNotify } from '@/composables/notify'
  import { supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { uploadPhoto, uploadVideo } from '@/utils/gallery'
  import { photoMeta, runQueue } from '@/utils/images'
  import { MAX_VIDEO_BYTES, videoMeta, videoType } from '@/utils/videos'

  const props = withDefaults(defineProps<{
    /** the gallery to upload into; may create it first (e.g. for an event) */
    resolveGallery: () => Promise<Pick<Gallery, 'id' | 'organization_id'>>
    label?: string
    icon?: string
    variant?: 'flat' | 'tonal' | 'text'
    /** offer the button for videos next to it */
    videos?: boolean
  }>(), { label: 'Fotos hochladen', icon: 'mdi-image-plus-outline', variant: 'flat', videos: true })
  const emit = defineEmits<{ uploaded: [photos: GalleryPhoto[]] }>()

  const notify = useNotify()
  const session = useSessionStore()
  const input = ref<HTMLInputElement>()
  const videoInput = ref<HTMLInputElement>()
  const running = ref(false)
  const done = ref(0)
  const total = ref(0)
  // finished files plus the part of the video on its way
  const progress = ref(0)
  // "12 von 80 MB" of the video on its way
  const videoBytes = ref('')
  const maxMb = Math.round(MAX_VIDEO_BYTES / 1024 / 1024)
  const tooLarge = ref<string[]>([])
  let aborter: AbortController | null = null
  const status = computed(() => videoBytes.value ? `Video wird hochgeladen (${videoBytes.value})` : 'Fotos werden verkleinert und hochgeladen')

  const asking = ref(false)
  const files = ref<File[]>([])
  const times = ref<Array<Date | null>>([])
  const withoutTime = ref(0)
  const photographer = ref<string | null>(null)
  const photographerName = ref('')
  const outsider = ref(false)
  const people = ref<Array<{ id: string, name: string }>>([])

  const videoCount = computed(() => files.value.filter(f => videoType(f)).length)
  const summary = computed(() => {
    const known = times.value.filter((d): d is Date => d !== null).map(d => d.getTime()).toSorted((a, b) => a - b)
    const photoCount = files.value.length - videoCount.value
    const count = [
      photoCount > 0 ? `${photoCount} ${photoCount === 1 ? 'Foto' : 'Fotos'}` : '',
      videoCount.value > 0 ? `${videoCount.value} ${videoCount.value === 1 ? 'Video' : 'Videos'}` : '',
    ].filter(Boolean).join(' und ')
    if (known.length === 0) {
      return count
    }
    const fmt = (t: number) => format(t, 'dd.MM.yyyy HH:mm')
    return known.length === 1 || known[0] === known.at(-1) ? `${count}, aufgenommen ${fmt(known[0]!)}` : `${count}, aufgenommen ${fmt(known[0]!)} – ${fmt(known.at(-1)!)}`
  })

  async function loadPeople () {
    if (people.value.length > 0) {
      return
    }
    const { data } = await supabase.from('persons').select('id, first_name, last_name').order('last_name').limit(1000)
    people.value = (data ?? []).map(p => ({ id: p.id, name: `${p.first_name} ${p.last_name}` }))
  }

  async function picked (e: Event) {
    const all = [...((e.target as HTMLInputElement).files ?? [])].filter(f => f.type.startsWith('image/') || videoType(f))
    ;(e.target as HTMLInputElement).value = ''
    const big = all.filter(f => !f.type.startsWith('image/') && f.size > MAX_VIDEO_BYTES)
    const picked = all.filter(f => !big.includes(f))
    if (picked.length === 0) {
      if (big.length > 0) {
        notify.error(`${big.map(f => f.name).join(', ')}: größer als ${maxMb} MB. Kürze das Video am Handy und lade es dann hoch.`)
      }
      return
    }
    tooLarge.value = big.map(f => f.name)
    files.value = picked
    const metas = await Promise.all(picked.map(async f => {
      if (videoType(f) && !f.type.startsWith('image/')) {
        const meta = await videoMeta(f)
        return { takenAt: meta.takenAt, found: meta.takenAt !== null }
      }
      const meta = await photoMeta(f)
      return { takenAt: meta.takenAt, found: meta.source === 'exif' }
    }))
    times.value = metas.map(m => m.found ? m.takenAt : null)
    withoutTime.value = metas.filter(m => !m.found).length
    photographer.value = session.selfPerson?.id ?? null
    photographerName.value = ''
    outsider.value = false
    loadPeople()
    asking.value = true
  }

  /** the dialog's "Hochladen": runs in the background with the progress bar at the bottom */
  function start () {
    upload(files.value, { photographerPersonId: outsider.value ? null : photographer.value, photographerName: outsider.value ? photographerName.value.trim() : '' })
    return true
  }

  const isVideoFile = (f: File) => !f.type.startsWith('image/') && videoType(f) !== null

  // leaving the page stops a running upload: the browser asks first
  function warn (e: BeforeUnloadEvent) {
    e.preventDefault()
  }
  onBeforeUnmount(() => window.removeEventListener('beforeunload', warn))

  function cancel () {
    aborter?.abort()
  }

  async function upload (list: File[], extra: { photographerPersonId: string | null, photographerName: string }) {
    running.value = true
    done.value = 0
    progress.value = 0
    total.value = list.length
    aborter = new AbortController()
    window.addEventListener('beforeunload', warn)
    const uploaded: GalleryPhoto[] = []
    const photoFiles = list.filter(f => !isVideoFile(f))
    const videoFiles = list.filter(f => isVideoFile(f))
    try {
      const gallery = await props.resolveGallery()
      const photoErrors = await runQueue(photoFiles, async file => {
        uploaded.push(await uploadPhoto(gallery, file, extra))
      }, n => {
        done.value = n
        progress.value = n
      })
      // videos one after the other: the connection is the limit, not the device
      const videoErrors = await runQueue(videoFiles, async file => {
        const before = done.value
        if (aborter!.signal.aborted) {
          throw new DOMException('Abgebrochen', 'AbortError')
        }
        try {
          uploaded.push(await uploadVideo(gallery, file, {
            ...extra,
            signal: aborter!.signal,
            onProgress: (sent, size) => {
              progress.value = before + (size ? sent / size : 0)
              videoBytes.value = `${Math.round(sent / 1024 / 1024)} von ${Math.round(size / 1024 / 1024)} MB`
            },
          }))
        } finally {
          videoBytes.value = ''
        }
      }, n => {
        done.value = photoFiles.length + n
        progress.value = done.value
      }, 1)
      const errors = [...photoErrors, ...videoErrors]
      const noun = videoFiles.length === 0 ? 'Fotos' : (photoFiles.length === 0 ? 'Videos' : 'Dateien')
      if (aborter.signal.aborted) {
        notify.info('Abgebrochen. Wählst du dasselbe Video noch einmal, geht es dort weiter.')
      } else if (errors.length > 0) {
        console.error(errors)
        const reason = errors.find(e => e instanceof Error && (e.message.startsWith('HEIC') || /MB|Videoformat/.test(e.message)))
        notify.error(reason instanceof Error ? reason.message : `${errors.length} von ${list.length} ${noun} konnten nicht hochgeladen werden.`)
      } else if (videoFiles.length === 0) {
        notify.success(list.length === 1 ? 'Foto hochgeladen' : `${list.length} Fotos hochgeladen`)
      } else {
        notify.success(list.length === 1 ? 'Video hochgeladen' : `${list.length} ${noun} hochgeladen`)
      }
    } catch (error) {
      console.error(error)
      notify.error('Die Dateien konnten nicht hochgeladen werden.')
    } finally {
      running.value = false
      aborter = null
      window.removeEventListener('beforeunload', warn)
      emit('uploaded', uploaded)
    }
  }
</script>
