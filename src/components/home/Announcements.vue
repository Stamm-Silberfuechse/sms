<template>
  <div v-if="visible.length > 0" class="mb-4" data-test="announcements">
    <v-card
      v-for="a in shown"
      :key="a.id"
      class="mb-3"
      :data-announcement="a.title"
      variant="flat"
    >
      <v-card-item>
        <template #prepend>
          <v-icon color="primary" icon="mdi-bullhorn-outline" />
        </template>

        <v-card-title class="text-wrap">{{ a.title }}</v-card-title>
      </v-card-item>

      <v-card-text v-if="a.body_html" class="pt-0">
        <!-- eslint-disable-next-line vue/no-v-html -- cleaned by safeHtml (DOMPurify, editor tags only) -->
        <div class="announcement-body" v-html="safeHtml(a.body_html)" />
      </v-card-text>

      <v-card-actions v-if="a.links.length > 0" class="px-4 pt-0 flex-wrap">
        <v-btn
          v-for="(link, i) in a.links"
          :key="i"
          v-bind="linkProps(link.url)"
          :color="i === 0 ? 'primary' : undefined"
          :variant="i === 0 ? 'flat' : 'tonal'"
        >
          {{ link.label }}
        </v-btn>
      </v-card-actions>

      <v-card-text class="text-body-small text-medium-emphasis pt-0">{{ footer(a) }}</v-card-text>
    </v-card>

    <div v-if="visible.length > LIMIT" class="text-center">
      <v-btn variant="text" @click="showAll = !showAll">{{ showAll ? 'Weniger anzeigen' : `Alle anzeigen (${visible.length})` }}</v-btn>
    </div>

  </div>
</template>

<script lang="ts" setup>
  // The announcements of the start page (#74): the current ones for the audience, newest first. They are written and maintained
  // under Verwaltung → Ankündigungen (Fab menu of the start page).
  import type { Announcement } from '@/types/db'
  import { format, parseISO } from 'date-fns'
  import { computed, onMounted, ref, watch } from 'vue'
  import { announcementsChanged } from '@/composables/announcement'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { isInternal, phaseOf } from '@/utils/announcements'
  import { safeHtml } from '@/utils/html'

  const LIMIT = 5
  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notify = useNotify()

  const all = ref<Announcement[]>([])
  const showAll = ref(false)

  const visible = computed(() => all.value.filter(a => phaseOf(a) === 'current'))
  const shown = computed(() => (showAll.value ? visible.value : visible.value.slice(0, LIMIT)))

  async function load () {
    const { data, error } = await supabase.from('announcements')
      .select('*, announcement_groups(group_id)')
      .eq('organization_id', session.org!.id)
      .order('visible_from', { ascending: false })
    if (error) {
      notify.error(describeError(error))
      return
    }
    all.value = data as Announcement[]
  }

  function linkProps (url: string) {
    return isInternal(url) ? { to: url } : { href: url, target: '_blank', rel: 'noopener' }
  }

  function footer (a: Announcement): string {
    const names = (a.announcement_groups ?? []).map(g => organization.flatGroups.find(x => x.id === g.group_id)?.name).filter(Boolean)
    return [names.length > 0 ? `für ${names.join(', ')}` : 'für alle', format(parseISO(a.created_at), 'dd.MM.yyyy')].join(' · ')
  }

  onMounted(load)
  watch(announcementsChanged, load)
  defineExpose({ load })
</script>

<style scoped>
.announcement-body :deep(p) { margin: 0 0 12px; }
.announcement-body :deep(p:last-child) { margin-bottom: 0; }
.announcement-body :deep(h2) { font-size: 18px; line-height: 1.3; margin: 12px 0 8px; }
.announcement-body :deep(h3) { font-size: 16px; line-height: 1.3; margin: 12px 0 6px; }
.announcement-body :deep(ul), .announcement-body :deep(ol) { margin: 0 0 12px; padding-left: 24px; }
</style>
