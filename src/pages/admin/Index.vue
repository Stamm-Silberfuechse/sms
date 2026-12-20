<template>
  <v-container max-width="1400">
    <PageTitle title="Verwaltung" />

    <v-row>
      <v-col v-for="p in pages" :key="p.title" cols="12" md="6">
        <v-card class="h-100" hover :to="p.to" variant="flat">
          <v-card-item class="py-5">
            <template #prepend>
              <v-avatar class="mr-2" color="primary" size="48" variant="tonal">
                <v-icon :icon="p.icon" />
              </v-avatar>
            </template>

            <v-card-title>{{ p.title }}</v-card-title>
            <v-card-subtitle class="text-wrap">{{ p.description }}</v-card-subtitle>

            <template #append>
              <v-icon icon="mdi-chevron-right" />
            </template>
          </v-card-item>
        </v-card>
      </v-col>
    </v-row>
  </v-container>
</template>

<script lang="ts" setup>
  import { computed } from 'vue'
  import PageTitle from '@/components/PageTitle.vue'
  import { useSessionStore } from '@/stores/session'
  import { adminPages } from '@/utils/navigation'

  const session = useSessionStore()
  const pages = computed(() => adminPages(session))
</script>
