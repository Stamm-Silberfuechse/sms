<template>
  <v-container max-width="900">
    <PageTitle title="Änderungen" />

    <v-card
      v-for="s in shown"
      :key="s.heading"
      class="mb-4"
      variant="flat"
    >
      <v-card-title class="d-flex align-center flex-wrap ga-2">
        <span class="text-wrap">{{ headline(s) }}</span>
        <v-chip v-if="s === current" color="primary" size="small" variant="tonal">Diese Version</v-chip>
        <v-spacer />
        <span v-if="s.date && headline(s) !== s.date" class="text-body-2 text-medium-emphasis">{{ s.date }}</span>
      </v-card-title>

      <v-card-subtitle v-if="s.title && (s.version || s.unreleased)">
        {{ s.unreleased ? 'Noch nicht veröffentlicht' : `Version ${s.version}` }}
      </v-card-subtitle>

      <v-card-text>
        <div v-for="g in s.groups" :key="g.title" class="mb-3">
          <div v-if="g.title" class="text-subtitle-2 mb-1">{{ g.title }}</div>

          <ul class="pl-6">
            <li v-for="(item, i) in g.items" :key="i">
              <template v-for="(part, j) in itemParts(item)" :key="j">
                <a v-if="part.href" :href="part.href" rel="noopener" target="_blank">{{ part.text }}</a>
                <template v-else>{{ part.text }}</template>
              </template>
            </li>
          </ul>
        </div>

        <p v-if="s.groups.length === 0" class="text-medium-emphasis">Noch nichts.</p>
      </v-card-text>
    </v-card>
  </v-container>
</template>

<script lang="ts" setup>
  // What changed for the users, newest first. CHANGELOG.md is compiled into the app; the section "Unveröffentlicht" is only shown
  // outside of production (there it is what dev and beta have beyond the last release).
  import type { ChangelogSection } from '@/utils/changelog'
  import { computed, onBeforeUnmount, onMounted } from 'vue'
  import PageTitle from '@/components/PageTitle.vue'
  import { useConfig } from '@/config'
  import { currentSection, itemParts, parseChangelog } from '@/utils/changelog'
  import { appVersion, versionLabel } from '@/utils/version'
  import changelog from '../../CHANGELOG.md?raw'

  const sections = parseChangelog(changelog)
  const production = (useConfig().deployment?.stage ?? 'production') === 'production'
  const shown = computed(() => sections.filter(s => !s.unreleased || (!production && s.groups.length > 0)))
  const current = currentSection(sections, versionLabel(appVersion))

  /** the card's headline: the section's title, else its version (or the period of the early history) */
  function headline (s: ChangelogSection): string {
    if (s.title) {
      return s.title
    }
    return s.unreleased ? 'Noch nicht veröffentlicht' : (s.version || s.date)
  }

  // the browser tab names the page in front of the app's title (set by the layout), as the public pages do
  let appTitle = ''
  onMounted(() => {
    appTitle = document.title
    document.title = `Änderungen – ${appTitle}`
  })
  onBeforeUnmount(() => {
    document.title = appTitle
  })
</script>
