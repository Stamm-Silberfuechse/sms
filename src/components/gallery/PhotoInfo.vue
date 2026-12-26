<template>
  <FormDialog
    v-model="open"
    max-width="520"
    readonly
    title="Details"
    @open="load"
  >
    <template #activator="{ props: activator }">
      <slot name="activator" :props="activator" />
    </template>

    <dl class="info">
      <dt>Aufgenommen</dt>

      <dd>
        {{ photo.taken_at ? format(parseISO(photo.taken_at), 'dd.MM.yyyy, HH:mm') : '–' }}
        <span v-if="photo.taken_at" class="text-body-small text-medium-emphasis">{{ SOURCES[photo.taken_at_source] }}</span>
      </dd>

      <dt>Fotograf*in</dt>
      <dd>{{ photographer || '–' }}</dd>

      <template v-if="photo.caption">
        <dt>Bildunterschrift</dt>
        <dd>{{ photo.caption }}</dd>
      </template>

      <dt>Kamera</dt>
      <dd>{{ photo.camera || '–' }}</dd>

      <dt>Hochgeladen</dt>
      <dd>{{ [uploader, format(parseISO(photo.created_at), 'dd.MM.yyyy')].filter(Boolean).join(' · ') }}</dd>

      <template v-if="people">
        <dt>Personen</dt>
        <dd>{{ people }}</dd>
      </template>

      <template v-if="publicText">
        <dt>Öffentlich</dt>
        <dd>{{ publicText }}</dd>
      </template>

      <dt>Datei</dt>

      <dd>{{ fileText }}</dd>
    </dl>

    <template #actions-start>
      <v-btn
        v-if="canEdit"
        prepend-icon="mdi-pencil-outline"
        variant="text"
        @click="editing = true"
      >
        Bearbeiten
      </v-btn>

      <ChangeHistoryDialog
        v-if="canHistory"
        :subject-id="photo.id"
        subject-type="photo"
      >
        <template #activator="{ props: activator }">
          <v-btn
            v-bind="activator"
            prepend-icon="mdi-history"
            variant="text"
          >
            Änderungen
          </v-btn>
        </template>
      </ChangeHistoryDialog>
    </template>

    <FormDialog
      v-model="editing"
      :max-width="isVideo ? 640 : undefined"
      :on-submit="save"
      :title="isVideo ? 'Video bearbeiten' : 'Foto bearbeiten'"
      @open="reset"
    >
      <template v-if="isVideo && draft.posterAt !== null">
        <div class="text-title-small mb-2">Cover</div>
        <VideoCoverPicker v-model="draft.posterAt" class="mb-4" :photo="photo" />
      </template>

      <div class="form-grid">
        <v-text-field v-model="draft.caption" class="full" label="Bildunterschrift" />

        <v-autocomplete
          v-if="!draft.outsider"
          v-model="draft.person"
          class="full"
          clearable
          item-title="name"
          item-value="id"
          :items="people_"
          label="Fotograf*in"
        />

        <v-text-field v-else v-model="draft.name" class="full" label="Fotograf*in (Name)" />

        <v-switch
          v-model="draft.outsider"
          class="full"
          density="compact"
          hide-details
          label="Jemand außerhalb"
        />

        <v-date-input v-model="draft.date" clearable label="Datum" />

        <v-text-field
          v-model="draft.time"
          label="Uhrzeit"
          type="time"
        />
      </div>
    </FormDialog>
  </FormDialog>
</template>

<script lang="ts" setup>
  // Details of one photo (capture time and where it came from, photographer, camera, uploader, file) and,
  // for those who may, a form to change caption, photographer and capture time.
  import type { GalleryPhoto } from '@/types/db'
  import { format, parseISO } from 'date-fns'
  import { computed, reactive, ref } from 'vue'
  import ChangeHistoryDialog from '@/components/ChangeHistoryDialog.vue'
  import FormDialog from '@/components/FormDialog.vue'
  import VideoCoverPicker from '@/components/gallery/VideoCoverPicker.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api } from '@/utils/api'
  import { dateToIso } from '@/utils/format'
  import { variantPath } from '@/utils/images'
  import { forgetSigned, formatSize } from '@/utils/storage'
  import { formatDuration } from '@/utils/videos'

  const SOURCES = { exif: 'laut Kamera', video: 'laut Video', file: 'Dateidatum', manual: 'von Hand' } as const

  const props = defineProps<{
    photo: GalleryPhoto
    /** who is tagged and whether it is public: only passed for those who may see it */
    people?: string
    publicText?: string
  }>()
  const emit = defineEmits<{ changed: [] }>()

  const session = useSessionStore()
  const notify = useNotify()
  const open = ref(false)
  const editing = ref(false)
  const uploader = ref('')
  const people_ = ref<Array<{ id: string, name: string }>>([])
  const names = ref(new Map<string, string>())
  const draft = reactive({ caption: '', person: null as string | null, name: '', outsider: false, date: null as Date | null, time: '', posterAt: null as number | null })
  // where the cover was when the form opened: only a moved slider makes a new one
  let posterStart: number | null = null
  const isVideo = computed(() => props.photo.kind === 'video')

  const canEdit = computed(() => session.can('galleries.write') || (!!props.photo.created_by && props.photo.created_by === session.me?.account_id))
  const canHistory = computed(() => session.can('galleries.write') || session.can('faces.read'))
  const fileText = computed(() => [
    props.photo.original_name,
    (props.photo.size ?? 0) > 0 ? formatSize(props.photo.size!) : '',
    props.photo.width ? `${props.photo.width} × ${props.photo.height}` : '',
    props.photo.kind === 'video' ? ['Video', formatDuration(props.photo.duration)].filter(Boolean).join(' ') : '',
  ].filter(Boolean).join(' · ') || '–')
  const photographer = computed(() => props.photo.photographer_person_id
    ? names.value.get(props.photo.photographer_person_id) ?? ''
    : props.photo.photographer_name)

  async function load () {
    uploader.value = ''
    const [accounts, person] = await Promise.all([
      props.photo.created_by ? supabase.rpc('account_names', { ids: [props.photo.created_by] }) : Promise.resolve({ data: [] }),
      props.photo.photographer_person_id
        ? supabase.from('persons').select('id, first_name, last_name').eq('id', props.photo.photographer_person_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ])
    uploader.value = (accounts.data as Array<{ name: string }> | null)?.[0]?.name ?? ''
    const p = person.data as { id: string, first_name: string, last_name: string } | null
    if (p) {
      names.value = new Map([[p.id, `${p.first_name} ${p.last_name}`]])
    }
  }

  async function reset () {
    draft.caption = props.photo.caption
    draft.person = props.photo.photographer_person_id
    draft.name = props.photo.photographer_name
    draft.outsider = !props.photo.photographer_person_id && !!props.photo.photographer_name
    const taken = props.photo.taken_at ? parseISO(props.photo.taken_at) : null
    draft.date = taken
    draft.time = taken ? format(taken, 'HH:mm') : ''
    posterStart = isVideo.value ? props.photo.poster_at ?? Math.min(0.5, (props.photo.duration ?? 1) / 2) : null
    draft.posterAt = posterStart
    if (people_.value.length === 0) {
      const { data } = await supabase.from('persons').select('id, first_name, last_name').order('last_name').limit(1000)
      people_.value = (data ?? []).map(p => ({ id: p.id, name: `${p.first_name} ${p.last_name}` }))
    }
  }

  async function save () {
    const change: Record<string, unknown> = {
      caption: draft.caption.trim(),
      photographer_person_id: draft.outsider ? null : draft.person,
      photographer_name: draft.outsider ? draft.name.trim() : '',
    }
    if (draft.date) {
      const takenAt = new Date(`${dateToIso(draft.date)}T${draft.time || '00:00'}`)
      if (takenAt.toISOString() !== props.photo.taken_at && takenAt.getTime() !== (props.photo.taken_at ? parseISO(props.photo.taken_at).getTime() : 0)) {
        change.taken_at = takenAt.toISOString()
        change.taken_at_source = 'manual'
      }
    }
    const { error } = await supabase.from('gallery_photos').update(change).eq('id', props.photo.id)
    if (error) {
      notify.error(describeError(error))
      return false
    }
    if (isVideo.value && draft.posterAt !== null && draft.posterAt !== posterStart) {
      try {
        await api(`/videos/${props.photo.id}/poster`, { method: 'POST', body: JSON.stringify({ at: draft.posterAt }) })
      } catch (error_) {
        notify.error(`Das Cover wurde nicht geändert: ${(error_ as Error).message}`)
        return false
      }
      // same file names, new pictures: sign them anew so no browser shows the old cover
      forgetSigned('gallery', [props.photo.thumbnail_path, variantPath(props.photo.path, 'md')])
    }
    notify.success('Gespeichert')
    emit('changed')
    open.value = false
    return true
  }
</script>

<style scoped>
.info {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 8px 16px;
}
.info dt { color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity)); }
.info dd { margin: 0; overflow-wrap: anywhere; }
</style>
