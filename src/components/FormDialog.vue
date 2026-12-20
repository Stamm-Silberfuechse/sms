<template>
  <v-dialog
    v-model="open"
    :fullscreen="mobile"
    :max-width="maxWidth"
    :persistent="busy"
    scrollable
    :transition="mobile ? 'dialog-bottom-transition' : undefined"
  >
    <template #activator="{ props: activator }">
      <slot name="activator" :props="activator" />
    </template>

    <!-- header and buttons stay in place, only the content scrolls; the buttons reach the form
         through its id (form="...") because Vuetify's scrollable layout needs v-card-text as a
         direct child of the card -->
    <v-card :rounded="mobile ? 0 : 'lg'">
      <v-toolbar
        v-if="mobile"
        class="flex-grow-0"
        color="surface"
        density="comfortable"
        flat
      >
        <v-btn aria-label="Schließen" :disabled="busy" icon="mdi-close" @click="open = false" />
        <v-toolbar-title class="text-title-large">{{ title }}</v-toolbar-title>

        <v-btn
          v-if="!readonly"
          class="mr-2"
          color="primary"
          :form="formId"
          :loading="busy"
          type="submit"
          variant="flat"
        >
          {{ submitText }}
        </v-btn>
      </v-toolbar>

      <v-card-item v-else class="pt-5 px-6">
        <v-card-title class="text-headline-small">{{ title }}</v-card-title>
        <v-card-subtitle v-if="subtitle" class="text-wrap">{{ subtitle }}</v-card-subtitle>
      </v-card-item>

      <v-divider v-if="mobile" />

      <v-card-text :class="mobile ? 'px-4 pt-4 pb-6' : 'px-6 pt-4 pb-4'">
        <p v-if="mobile && subtitle" class="text-medium-emphasis mb-4">{{ subtitle }}</p>

        <v-form :id="formId" ref="form" @submit.prevent="submit">
          <slot />
        </v-form>

        <div v-if="mobile && $slots['actions-start']" class="d-flex flex-wrap ga-2 mt-4">
          <slot name="actions-start" />
        </div>
      </v-card-text>

      <template v-if="!mobile">
        <v-divider />

        <v-card-actions class="px-6 py-3">
          <slot name="actions-start" />
          <v-spacer />
          <v-btn :disabled="busy" variant="text" @click="open = false">{{ readonly ? 'Schließen' : 'Abbrechen' }}</v-btn>

          <v-btn
            v-if="!readonly"
            color="primary"
            :form="formId"
            :loading="busy"
            type="submit"
            variant="flat"
          >{{ submitText }}</v-btn>
        </v-card-actions>
      </template>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
  // One look for all form dialogs. Usage:
  //   <FormDialog v-model="open" title="Neue Gruppe" :on-submit="save" @open="reset">
  //     <template #activator="{ props }"><v-btn v-bind="props">Anlegen</v-btn></template>
  //     <div class="form-grid"> ...fields... </div>
  //   </FormDialog>
  // onSubmit runs after the form validated; returning true closes the dialog.
  // Phones: full screen with a toolbar (close, title, save); desktop: card with buttons below.
  import { computed, ref, useId, watch } from 'vue'
  import { useDisplay } from 'vuetify'

  const props = withDefaults(defineProps<{
    title: string
    subtitle?: string
    submitText?: string
    maxWidth?: number | string
    readonly?: boolean
    onSubmit?: () => Promise<boolean> | boolean
  }>(), { submitText: 'Speichern', maxWidth: 560, readonly: false, subtitle: undefined, onSubmit: undefined })
  const emit = defineEmits<{ open: [] }>()

  const open = defineModel<boolean>({ default: false })
  const { xs } = useDisplay()
  const mobile = computed(() => xs.value)
  const busy = ref(false)
  const formId = `form-${useId()}`
  const form = ref<{ validate: () => Promise<{ valid: boolean }>, resetValidation: () => void }>()

  watch(open, isOpen => {
    if (isOpen) {
      emit('open')
      form.value?.resetValidation()
    }
  })

  async function submit () {
    if (props.readonly || busy.value || !(await form.value!.validate()).valid) {
      return
    }
    busy.value = true
    try {
      if (await props.onSubmit?.()) {
        open.value = false
      }
    } finally {
      busy.value = false
    }
  }
</script>
