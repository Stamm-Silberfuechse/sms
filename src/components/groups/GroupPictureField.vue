<template>
  <div class="picture-field">
    <div class="text-body-medium text-medium-emphasis mb-1">{{ label }}</div>

    <div class="d-flex align-center ga-3">
      <v-avatar v-if="shape === 'square'" color="surface-variant" :size="72">
        <v-img
          v-if="preview"
          alt=""
          cover
          :src="preview"
        />

        <v-icon v-else icon="mdi-image-outline" />
      </v-avatar>

      <v-sheet v-else class="wide d-flex align-center justify-center" color="surface-variant" rounded>
        <v-img
          v-if="preview"
          alt=""
          aspect-ratio="3"
          cover
          :src="preview"
        />

        <v-icon v-else icon="mdi-image-outline" />
      </v-sheet>

      <div class="d-flex flex-column align-start">
        <v-btn prepend-icon="mdi-image-plus-outline" size="small" variant="tonal" @click="input?.click()">
          {{ preview ? 'Anderes Bild' : 'Bild hochladen' }}
        </v-btn>

        <v-btn
          v-if="preview"
          class="mt-1"
          prepend-icon="mdi-delete-outline"
          size="small"
          variant="text"
          @click="clear"
        >Entfernen</v-btn>
      </div>
    </div>

    <div class="text-body-small text-medium-emphasis mt-1">{{ hint }}</div>

    <input
      ref="input"
      accept="image/*"
      class="d-none"
      :data-test="`${shape}-input`"
      type="file"
      @change="picked"
    >
  </div>
</template>

<script lang="ts" setup>
  // One picture of a group in the edit dialog: the chosen file (stored when the dialog is saved) or the removal of the current one.
  import { onBeforeUnmount, ref, watch } from 'vue'
  import { signedUrls } from '@/utils/storage'

  export interface PictureChoice { file: File | null, removed: boolean }

  const model = defineModel<PictureChoice>({ required: true })
  const props = defineProps<{ label: string, hint: string, shape: 'square' | 'wide', current?: string | null }>()

  const input = ref<HTMLInputElement>()
  const preview = ref<string | null>(null)
  let objectUrl: string | null = null

  function forget () {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl)
      objectUrl = null
    }
  }

  watch(() => [model.value, props.current] as const, async ([choice, path]) => {
    forget()
    if (choice.file) {
      objectUrl = URL.createObjectURL(choice.file)
      preview.value = objectUrl
    } else if (choice.removed || !path) {
      preview.value = null
    } else {
      preview.value = (await signedUrls('avatars', [path]))[path] ?? null
    }
  }, { immediate: true, deep: true })

  onBeforeUnmount(forget)

  function picked (e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0]
    ;(e.target as HTMLInputElement).value = ''
    if (file) {
      model.value = { file, removed: false }
    }
  }

  function clear () {
    model.value = { file: null, removed: true }
  }
</script>

<style scoped>
.wide {
  width: 216px;
  overflow: hidden;
}
</style>
