<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'admin' }" title="Dateien" />

    <StorageOverview v-if="canOverview" class="mb-4" />

    <FileBrowser v-if="canBrowse" />
  </v-container>
</template>

<script lang="ts" setup>
  // All about stored files on one page: usage and cleanup (administration), then the tree of every file (media.read).
  import { computed } from 'vue'
  import FileBrowser from '@/components/admin/FileBrowser.vue'
  import StorageOverview from '@/components/admin/StorageOverview.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import { useSessionStore } from '@/stores/session'

  const session = useSessionStore()
  const canOverview = computed(() => session.can('org.admin'))
  const canBrowse = computed(() => session.can('media.read'))
</script>
