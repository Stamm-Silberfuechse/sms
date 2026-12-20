<template>
  <v-tabs v-if="tabs.length > 1" class="mb-4" color="primary" :model-value="current">
    <v-tab
      v-for="t in tabs"
      :key="t.name"
      :prepend-icon="t.icon"
      :to="{ name: t.name }"
      :value="t.name"
    >{{ t.title }}</v-tab>
  </v-tabs>
</template>

<script lang="ts" setup>
  // Members, groups and lists share one navigation entry; these tabs switch between their pages.
  import { computed } from 'vue'
  import { useRoute } from 'vue-router'
  import { useSessionStore } from '@/stores/session'
  import { canUseLists } from '@/utils/lists'

  const route = useRoute()
  const session = useSessionStore()

  const tabs = computed(() => [
    { name: 'members', title: 'Mitglieder', icon: 'mdi-account-multiple-outline', show: session.can('persons.read') || session.isLeader },
    { name: 'groups', title: 'Gruppen', icon: 'mdi-account-group-outline', show: true },
    { name: 'org-chart', title: 'Organigramm', icon: 'mdi-sitemap-outline', show: session.can('persons.read') || session.isLeader },
    { name: 'households', title: 'Haushalte', icon: 'mdi-home-account', show: session.can('persons.read') },
    { name: 'lists', title: 'Listen', icon: 'mdi-table-large', show: canUseLists(session) },
  ].filter(t => t.show))
  const current = computed(() => {
    const name = String(route.name)
    return name.startsWith('list') ? 'lists' : (name.startsWith('household') ? 'households' : route.name)
  })
</script>
