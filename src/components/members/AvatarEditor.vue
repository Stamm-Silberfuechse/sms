<template>
  <FormDialog
    v-model="open"
    :max-width="460"
    :on-submit="save"
    title="Profilbild"
    @open="reset"
  >
    <template #activator="{ props: activator }">
      <slot name="activator" :props="activator" />
    </template>

    <div class="d-flex flex-column align-center ga-4">
      <div
        v-if="image"
        ref="stage"
        class="stage"
        :style="{ width: `${SIZE}px`, height: `${SIZE}px` }"
        @pointercancel="endDrag"
        @pointerdown="startDrag"
        @pointermove="drag"
        @pointerup="endDrag"
        @wheel.prevent="wheel"
      >
        <img
          alt=""
          draggable="false"
          :src="image.url"
          :style="{
            width: `${image.width * scale}px`,
            height: `${image.height * scale}px`,
            transform: `translate(${offset.x}px, ${offset.y}px)`,
          }"
        >

        <div class="mask" />
      </div>

      <v-btn
        v-else-if="!current"
        color="primary"
        prepend-icon="mdi-image-plus-outline"
        size="large"
        variant="tonal"
        @click="pick"
      >
        Foto auswählen
      </v-btn>

      <v-avatar v-else size="160"><v-img :src="current" /></v-avatar>

      <v-slider
        v-if="image"
        v-model="zoom"
        append-icon="mdi-magnify-plus-outline"
        class="w-100"
        color="primary"
        hide-details
        :max="3"
        :min="1"
        prepend-icon="mdi-magnify-minus-outline"
        :step="0.01"
      />

      <p v-if="image" class="text-medium-emphasis text-body-small text-center">Verschieben zum Ausrichten, zoomen mit dem Regler.</p>

      <input
        ref="input"
        accept="image/*"
        class="d-none"
        type="file"
        @change="loaded"
      >
    </div>

    <template #actions-start>
      <v-btn v-if="image || current" prepend-icon="mdi-image-edit-outline" variant="text" @click="pick">Anderes Foto</v-btn>
      <v-btn v-if="photoPath && !image" prepend-icon="mdi-delete-outline" variant="text" @click="removePhoto">Entfernen</v-btn>
    </template>
  </FormDialog>
</template>

<script lang="ts" setup>
  import { computed, ref, watch } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { AVATAR_SIZE, AVATAR_SMALL, cropSquare, variantPath } from '@/utils/images'
  import { signedUrls } from '@/utils/storage'

  const props = defineProps<{ personId: string, organizationId: string, photoPath: string | null }>()
  const emit = defineEmits<{ changed: [path: string | null] }>()

  const SIZE = 280
  const notify = useNotify()
  const open = ref(false)
  const input = ref<HTMLInputElement>()
  const image = ref<{ file: File, url: string, width: number, height: number } | null>(null)
  const current = ref<string | null>(null)
  const zoom = ref(1)
  const offset = ref({ x: 0, y: 0 })
  let dragStart: { x: number, y: number, ox: number, oy: number } | null = null

  // the image covers the square at zoom 1
  const baseScale = computed(() => image.value ? SIZE / Math.min(image.value.width, image.value.height) : 1)
  const scale = computed(() => baseScale.value * zoom.value)

  async function reset () {
    image.value = null
    zoom.value = 1
    current.value = props.photoPath ? (await signedUrls('avatars', [props.photoPath]))[props.photoPath] ?? null : null
  }

  function pick () {
    input.value?.click()
  }

  async function loaded (e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0]
    ;(e.target as HTMLInputElement).value = ''
    if (!file) {
      return
    }
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    image.value = { file, url: URL.createObjectURL(file), width: bitmap.width, height: bitmap.height }
    bitmap.close()
    zoom.value = 1
    center()
  }

  function center () {
    if (!image.value) {
      return
    }
    offset.value = { x: (SIZE - image.value.width * scale.value) / 2, y: (SIZE - image.value.height * scale.value) / 2 }
  }

  /** keeps the square covered */
  function clamp () {
    if (!image.value) {
      return
    }
    const w = image.value.width * scale.value
    const h = image.value.height * scale.value
    offset.value = {
      x: Math.min(0, Math.max(SIZE - w, offset.value.x)),
      y: Math.min(0, Math.max(SIZE - h, offset.value.y)),
    }
  }

  // zoom around the center of the square
  watch(zoom, (z, old) => {
    if (!image.value) {
      return
    }
    const ratio = z / old
    offset.value = {
      x: SIZE / 2 - (SIZE / 2 - offset.value.x) * ratio,
      y: SIZE / 2 - (SIZE / 2 - offset.value.y) * ratio,
    }
    clamp()
  })

  function startDrag (e: PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    dragStart = { x: e.clientX, y: e.clientY, ox: offset.value.x, oy: offset.value.y }
  }
  function drag (e: PointerEvent) {
    if (!dragStart) {
      return
    }
    offset.value = { x: dragStart.ox + e.clientX - dragStart.x, y: dragStart.oy + e.clientY - dragStart.y }
    clamp()
  }
  function endDrag () {
    dragStart = null
  }
  function wheel (e: WheelEvent) {
    zoom.value = Math.min(3, Math.max(1, zoom.value - e.deltaY * 0.002))
  }

  async function save (): Promise<boolean> {
    if (!image.value) {
      return true
    }
    const s = scale.value
    const crop = { x: -offset.value.x / s, y: -offset.value.y / s, size: SIZE / s }
    try {
      const [blob, small] = await Promise.all([cropSquare(image.value.file, crop, AVATAR_SIZE), cropSquare(image.value.file, crop, AVATAR_SMALL, 0.8)])
      const path = `${props.organizationId}/${props.personId}/${crypto.randomUUID()}.jpg`
      for (const [name, file] of [[path, blob], [variantPath(path, 'sm'), small]] as const) {
        const up = await supabase.storage.from('avatars').upload(name, file, { contentType: 'image/jpeg' })
        if (up.error) {
          await supabase.storage.from('avatars').remove([path, variantPath(path, 'sm')])
          throw up.error
        }
      }
      const { error } = await supabase.from('persons').update({ photo_path: path }).eq('id', props.personId)
      if (error) {
        await supabase.storage.from('avatars').remove([path, variantPath(path, 'sm')])
        throw error
      }
      if (props.photoPath) {
        await supabase.storage.from('avatars').remove([props.photoPath, variantPath(props.photoPath, 'sm')])
      }
      notify.success('Profilbild gespeichert')
      emit('changed', path)
      return true
    } catch (error) {
      notify.error(describeError(error as { code?: string, message?: string }))
      return false
    }
  }

  async function removePhoto () {
    const { error } = await supabase.from('persons').update({ photo_path: null }).eq('id', props.personId)
    if (error) {
      notify.error(describeError(error))
      return
    }
    await supabase.storage.from('avatars').remove([props.photoPath!])
    notify.success('Profilbild entfernt')
    emit('changed', null)
    open.value = false
  }
</script>

<style scoped>
.stage {
  position: relative;
  overflow: hidden;
  border-radius: 8px;
  touch-action: none;
  cursor: grab;
  background: rgb(var(--v-theme-surface-light));
}

.stage img {
  position: absolute;
  top: 0;
  left: 0;
  max-width: none;
  user-select: none;
  pointer-events: none;
}

/* round preview of the avatar */
.mask {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  box-shadow: 0 0 0 999px rgb(0 0 0 / 0.45);
  pointer-events: none;
}
</style>
