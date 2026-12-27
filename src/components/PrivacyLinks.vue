<template>
  <nav
    v-if="privacyUrl || imprintUrl"
    aria-label="Rechtliches"
    class="privacy-links text-body-small"
    :class="onPrimary ? 'on-primary' : 'text-medium-emphasis'"
  >
    <a v-if="privacyUrl" :href="privacyUrl" rel="noopener" target="_blank">Datenschutz</a>
    <a v-if="imprintUrl" :href="imprintUrl" rel="noopener" target="_blank">Impressum</a>
  </nav>
</template>

<script lang="ts" setup>
  // Links to the organization's privacy notice and imprint (Verwaltung → Datenschutz), on public pages and in the app.
  // on-primary: below a card on the red background of the sign-in pages (layouts/Blank.vue), in white
  defineProps<{ privacyUrl?: string | null, imprintUrl?: string | null, onPrimary?: boolean }>()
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

.privacy-links.on-primary {
  color: rgb(var(--v-theme-on-primary));
}
</style>
