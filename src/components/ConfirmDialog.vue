<template>
  <v-dialog max-width="400" :model-value="!!pending" @update:model-value="close(false)">
    <v-card v-if="pending" :title="pending.title">
      <v-card-text>{{ pending.text ?? 'Bist du sicher?' }}</v-card-text>

      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="close(false)">Abbrechen</v-btn>
        <v-btn color="primary" variant="flat" @click="close(true)">{{ pending.action ?? 'Löschen' }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
  import { pending } from '@/composables/confirm'

  function close (ok: boolean) {
    pending.value?.resolve(ok)
    pending.value = null
  }
</script>
