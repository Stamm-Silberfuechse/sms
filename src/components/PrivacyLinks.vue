<template>
  <nav v-if="privacyUrl || imprintUrl" aria-label="Rechtliches" class="privacy-links text-body-small text-medium-emphasis">
    <a v-if="privacyUrl" :href="privacyUrl" rel="noopener" target="_blank">Datenschutz</a>
    <a v-if="imprintUrl" :href="imprintUrl" rel="noopener" target="_blank">Impressum</a>
  </nav>
</template>

<script lang="ts" setup>
  // Links to the organization's privacy notice and imprint (Verwaltung → Datenschutz), on public pages and in the app.
  defineProps<{ privacyUrl?: string | null, imprintUrl?: string | null }>()
</script>

<style scoped>
.privacy-links {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 16px;
  padding: 16px 0 24px;
}

.privacy-links a {
  color: inherit;
}
</style>
