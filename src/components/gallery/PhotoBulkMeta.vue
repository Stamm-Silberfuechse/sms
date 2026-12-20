<template>
  <v-btn
    :disabled="photos.length === 0"
    prepend-icon="mdi-camera-account"
    size="small"
    variant="tonal"
    @click="photographerOpen = true"
  >
    Fotograf:in
  </v-btn>

  <v-btn
    :disabled="photos.length === 0"
    prepend-icon="mdi-clock-edit-outline"
    size="small"
    variant="tonal"
    @click="shiftOpen = true"
  >
    Zeit verschieben
  </v-btn>

  <FormDialog
    v-model="photographerOpen"
    max-width="480"
    :on-submit="savePhotographer"
    :subtitle="`${photos.length} ausgewählte Fotos`"
    title="Fotograf:in"
    @open="loadPeople"
  >
    <v-autocomplete
      v-if="!outsider"
      v-model="person"
      clearable
      item-title="name"
      item-value="id"
      :items="people"
      label="Wer hat die Fotos gemacht?"
    />

    <v-text-field v-else v-model="name" label="Name" />

    <v-switch
      v-model="outsider"
      density="compact"
      hide-details
      label="Jemand außerhalb"
    />
  </FormDialog>

  <FormDialog
    v-model="shiftOpen"
    max-width="480"
    :on-submit="shift"
    submit-text="Verschieben"
    :subtitle="`${photos.length} ausgewählte Fotos`"
    title="Aufnahmezeit verschieben"
    @open="hours = 1; minutes = 0"
  >
    <p class="text-medium-emphasis mb-3">Für Fotos, bei denen die Kamerauhr falsch ging. Negative Werte verschieben nach früher.</p>

    <div class="form-grid">
      <v-text-field
        v-model.number="hours"
        label="Stunden"
        type="number"
      />

      <v-text-field
        v-model.number="minutes"
        label="Minuten"
        type="number"
      />
    </div>

    <p v-if="preview" class="mt-2">{{ preview }}</p>
  </FormDialog>
</template>

<script lang="ts" setup>
  // Bulk changes for the selected photos: photographer and a shift of the capture time.
  import type { GalleryPhoto } from '@/types/db'
  import { addMinutes, format, parseISO } from 'date-fns'
  import { computed, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'

  const props = defineProps<{ photos: GalleryPhoto[] }>()
  const emit = defineEmits<{ changed: [] }>()
  const notify = useNotify()

  const photographerOpen = ref(false)
  const shiftOpen = ref(false)
  const person = ref<string | null>(null)
  const name = ref('')
  const outsider = ref(false)
  const people = ref<Array<{ id: string, name: string }>>([])
  const hours = ref(1)
  const minutes = ref(0)

  const total = computed(() => (Number(hours.value) || 0) * 60 + (Number(minutes.value) || 0))
  const preview = computed(() => {
    const first = props.photos.find(p => p.taken_at)
    if (!first?.taken_at || total.value === 0) {
      return ''
    }
    const from = parseISO(first.taken_at)
    return `Aus ${format(from, 'HH:mm')} wird ${format(addMinutes(from, total.value), 'HH:mm')} (erstes ausgewähltes Foto).`
  })

  async function loadPeople () {
    person.value = null
    name.value = ''
    outsider.value = false
    if (people.value.length === 0) {
      const { data } = await supabase.from('persons').select('id, first_name, last_name').order('last_name').limit(1000)
      people.value = (data ?? []).map(p => ({ id: p.id, name: `${p.first_name} ${p.last_name}` }))
    }
  }

  async function savePhotographer () {
    const { error } = await supabase.from('gallery_photos')
      .update({ photographer_person_id: outsider.value ? null : person.value, photographer_name: outsider.value ? name.value.trim() : '' })
      .in('id', props.photos.map(p => p.id))
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success('Gespeichert')
    emit('changed')
    return true
  }

  async function shift () {
    if (total.value === 0) {
      notify.error('Bitte eine Zeit angeben.')
      return false
    }
    const { error } = await supabase.rpc('shift_photo_times', { photos: props.photos.map(p => p.id), minutes: total.value })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success('Aufnahmezeit verschoben')
    emit('changed')
    return true
  }
</script>
