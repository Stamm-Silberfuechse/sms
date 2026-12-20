<template>
  <v-fab
    aria-label="Feedback geben"
    class="feedback-fab"
    color="secondary"
    data-test="feedback-fab"
    icon="mdi-message-alert-outline"
    size="small"
    variant="tonal"
    @click="feedbackOpen = true"
  />
</template>

<script lang="ts" setup>
  // A small button at the bottom right on every page: wish, bug or change for the developers (#268).
  import { feedbackOpen } from '@/composables/feedback'
</script>

<style scoped>
.feedback-fab {
  bottom: calc(16px + env(safe-area-inset-bottom));
  position: fixed;
  right: 16px;
  z-index: 999;
}
</style>
