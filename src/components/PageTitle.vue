<template>
  <div>
    <v-breadcrumbs
      v-if="mdAndUp"
      class="page-crumbs px-0 pb-0"
      data-test="breadcrumbs"
      density="compact"
      :items="crumbs"
    >
      <template #divider>
        <v-icon icon="mdi-chevron-right" size="small" />
      </template>

      <template #title="{ item }">
        <v-icon
          v-if="(item as Crumb).icon"
          :aria-label="item.title"
          :icon="(item as Crumb).icon"
          role="img"
          size="small"
          :title="item.title"
        />

        <template v-else>{{ item.title }}</template>
      </template>
    </v-breadcrumbs>

    <div class="page-title mb-3 mb-sm-4">
      <div class="page-title__main">
        <v-btn
          v-if="back"
          aria-label="Zurück"
          class="page-title__back"
          color="primary"
          :density="xs ? 'comfortable' : 'default'"
          icon="mdi-arrow-left"
          variant="text"
          @click="goBack"
        />

        <h1 class="heading text-primary font-Quicksand font-weight-bold">{{ title }}</h1>
      </div>

      <div v-if="$slots.default" class="page-title__actions">
        <slot />
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
  import type { Crumb } from '@/utils/crumbs'
  import type { RouteLocationRaw } from 'vue-router'
  import { computed } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { useDisplay } from 'vuetify'
  import { crumbsFor } from '@/utils/crumbs'

  const props = defineProps<{
    title: string
    /** true: browser back; a route: go there */
    back?: boolean | RouteLocationRaw
  }>()

  const router = useRouter()
  const route = useRoute()
  const { mdAndUp, xs } = useDisplay()
  const crumbs = computed(() => crumbsFor(route.name, route.params, props.title))

  function goBack () {
    if (typeof props.back === 'object' || typeof props.back === 'string') {
      router.push(props.back)
    } else if (window.history.length > 1) {
      router.back()
    } else {
      router.push('/')
    }
  }
</script>

<style scoped>
.page-crumbs {
  min-height: 0;
  padding-top: 4px;
}

/* desktop: breadcrumbs, title and content close together (#41) */
.page-crumbs + .page-title {
  margin-top: -4px;
}

.page-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
}

/* phones: the title sits closer to the app bar and the content */
@media (max-width: 599px) {
  .page-title {
    gap: 4px 12px;
  }

  .page-title__main h1 {
    margin-block: 4px;
  }
}

/* the arrow itself (not the button around it) lines up with the content below:
   48 px button - 24 px icon = 12 px per side; 36 px (comfortable on phones) = 6 px */
.page-title__back {
  margin-inline-start: -12px;
}

@media (max-width: 599px) {
  .page-title__back {
    margin-inline-start: -6px;
  }
}

/* arrow and title stay together; the title wraps instead of pushing the arrow onto its own line */
.page-title__main {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 1 1 280px;
  min-width: 0;
}

.page-title__main h1 {
  overflow-wrap: anywhere;
}

/* wider screens: no browser margin, the gaps around the title come from .page-title (#41) */
@media (min-width: 600px) {
  .page-title__main h1 {
    margin-block: 0;
  }
}

.page-title__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
</style>
