<template>
  <div data-test="open-points">
    <v-progress-linear v-if="loading" indeterminate />

    <v-alert
      v-else-if="total === 0"
      class="mb-4"
      data-test="all-done"
      icon="mdi-check-circle-outline"
      type="success"
      variant="tonal"
    >Alles erledigt: nichts Offenes im Kassenbuch.</v-alert>

    <v-row>
      <v-col
        v-for="p in points"
        :key="p.key"
        cols="12"
        md="6"
        xl="4"
      >
        <v-card :data-test="`open-${p.key}`" variant="flat">
          <v-card-item :prepend-icon="p.icon" :subtitle="p.hint">
            <template #title>
              <span class="text-headline-small mr-2" :class="p.count > 0 ? `text-${p.color}` : 'text-success'">{{ p.count }}</span>
              <span>{{ p.title }}</span>
            </template>
          </v-card-item>

          <v-card-actions>
            <v-btn
              :data-test="`show-${p.key}`"
              :disabled="p.count === 0"
              variant="text"
              @click="router.push({ query: p.query })"
            >Anzeigen</v-btn>
          </v-card-actions>
        </v-card>
      </v-col>
    </v-row>
  </div>
</template>

<script lang="ts" setup>
  // The dashboard of what is open in the cash book: a card per kind with its count and a link to the matching list.
  import { computed } from 'vue'
  import { useRouter } from 'vue-router'
  import { openPoints, openTotal } from '@/utils/ledgerOpen'

  const props = defineProps<{ counts: Record<string, number | string> | null, loading: boolean }>()
  const router = useRouter()
  const points = computed(() => openPoints(props.counts))
  const total = computed(() => openTotal(points.value))
</script>
