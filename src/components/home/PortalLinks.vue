<template>
  <v-card v-if="links.length > 0" data-test="portal-links" variant="flat">
    <v-card-item prepend-icon="mdi-link-variant" title="Links" />

    <v-list>
      <v-list-item
        v-for="l in links"
        :key="l.id"
        append-icon="mdi-open-in-new"
        :href="l.url"
        rel="noopener noreferrer"
        :subtitle="host(l.url)"
        target="_blank"
        :title="l.title"
      />
    </v-list>
  </v-card>
</template>

<script lang="ts" setup>
  // The card "Links" on the start page: outgoing links the administration chose for groups (loaded by the start page, so that the
  // cards appear together). It is only there when there are links; they are maintained under Verwaltung → Links (Fab menu).
  import type { PortalLink } from '@/types/db'

  defineProps<{ links: PortalLink[] }>()

  function host (url: string) {
    try {
      return new URL(url).host
    } catch {
      return url
    }
  }
</script>
