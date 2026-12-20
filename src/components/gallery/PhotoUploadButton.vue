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
    title="Fotos hochladen"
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

    <v-autocomplete
      v-if="!outsider"
      v-model="photographer"
      clearable
      item-title="name"
      item-value="id"
      :items="people"
      label="Wer hat die Fotos gemacht?"
    />

    <v-text-field v-else v-model="photographerName" label="Name der Fotografin / des Fotografen" />

    <v-switch
      v-model="outsider"
      density="compact"
      hide-details
      label="Jemand außerhalb"
    />
  </FormDialog>

  <v-snackbar location="bottom" :model-value="running" timeout="-1">
    Fotos werden verkleinert und hochgeladen … {{ done }} von {{ total }}
    <v-progress-linear class="mt-2" color="primary" :model-value="total ? (done / total) * 100 : 0" />
  </v-snackbar>
</template>

<script lang="ts" setup>
  import type { Gallery, GalleryPhoto } from '@/types/db'
  import { format } from 'date-fns'
  import { computed, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useNotify } from '@/composables/notify'
  import { supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { uploadPhoto } from '@/utils/gallery'
  import { photoMeta, runQueue } from '@/utils/images'

  const props = withDefaults(defineProps<{
    /** the gallery to upload into; may create it first (e.g. for an event) */
    resolveGallery: () => Promise<Pick<Gallery, 'id' | 'organization_id'>>
    label?: string
    icon?: string
    variant?: 'flat' | 'tonal' | 'text'
  }>(), { label: 'Fotos hochladen', icon: 'mdi-image-plus-outline', variant: 'flat' })
  const emit = defineEmits<{ uploaded: [photos: GalleryPhoto[]] }>()

  const notify = useNotify()
  const session = useSessionStore()
  const input = ref<HTMLInputElement>()
  const running = ref(false)
  const done = ref(0)
  const total = ref(0)

  const asking = ref(false)
  const files = ref<File[]>([])
  const times = ref<Array<Date | null>>([])
  const withoutTime = ref(0)
  const photographer = ref<string | null>(null)
  const photographerName = ref('')
  const outsider = ref(false)
  const people = ref<Array<{ id: string, name: string }>>([])

  const summary = computed(() => {
    const known = times.value.filter((d): d is Date => d !== null).map(d => d.getTime()).toSorted((a, b) => a - b)
    const count = `${files.value.length} ${files.value.length === 1 ? 'Foto' : 'Fotos'}`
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
    const picked = [...((e.target as HTMLInputElement).files ?? [])].filter(f => f.type.startsWith('image/'))
    ;(e.target as HTMLInputElement).value = ''
    if (picked.length === 0) {
      return
    }
    files.value = picked
    const metas = await Promise.all(picked.map(f => photoMeta(f)))
    times.value = metas.map(m => m.source === 'exif' ? m.takenAt : null)
    withoutTime.value = metas.filter(m => m.source !== 'exif').length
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

  async function upload (list: File[], extra: { photographerPersonId: string | null, photographerName: string }) {
    running.value = true
    done.value = 0
    total.value = list.length
    const uploaded: GalleryPhoto[] = []
    try {
      const gallery = await props.resolveGallery()
      const errors = await runQueue(list, async file => {
        uploaded.push(await uploadPhoto(gallery, file, extra))
      }, n => {
        done.value = n
      })
      if (errors.length > 0) {
        console.error(errors)
        const reason = errors.find(e => e instanceof Error && e.message.startsWith('HEIC'))
        notify.error(reason instanceof Error ? reason.message : `${errors.length} von ${list.length} Fotos konnten nicht hochgeladen werden.`)
      } else {
        notify.success(list.length === 1 ? 'Foto hochgeladen' : `${list.length} Fotos hochgeladen`)
      }
    } catch (error) {
      console.error(error)
      notify.error('Die Fotos konnten nicht hochgeladen werden.')
    } finally {
      running.value = false
      emit('uploaded', uploaded)
    }
  }
</script>
