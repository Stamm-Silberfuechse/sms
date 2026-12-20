<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'home' }" title="Ankündigungen">
      <v-btn
        color="primary"
        data-test="announcement-new"
        prepend-icon="mdi-bullhorn-outline"
        @click="create"
      >Neue Ankündigung</v-btn>
    </PageTitle>

    <v-card variant="flat">
      <div class="d-flex flex-wrap align-center ga-3 pa-4">
        <SearchField v-model="query" data-test="announcement-search" placeholder="Ankündigungen suchen" />

        <FilterChips v-model="phase" :items="PHASES" mandatory />
      </div>

      <v-data-table
        data-test="announcement-table"
        density="comfortable"
        :headers="headers"
        :items="shown"
        :items-per-page="50"
        :loading="loading"
        loading-text="Lädt …"
        :no-data-text="query || phase !== 'all' ? 'Keine Ankündigungen passen zur Suche.' : 'Noch keine Ankündigungen.'"
        :sort-by="[{ key: 'visible_from', order: 'desc' }]"
      >
        <template #[`item.title`]="{ item }">
          <span class="font-weight-medium">{{ item.title }}</span>
        </template>

        <template #[`item.groups`]="{ item }">
          <div class="d-flex flex-wrap ga-1 py-1">
            <GroupChip v-for="g in item.group_ids" :key="g" :group-id="g" />
            <span v-if="item.group_ids.length === 0" class="text-medium-emphasis">alle</span>
          </div>
        </template>

        <template #[`item.visible_from`]="{ item }">
          <span class="text-no-wrap">{{ day(item.visible_from) }} – {{ item.visible_until ? day(item.visible_until) : 'unbegrenzt' }}</span>
        </template>

        <template #[`item.phase`]="{ item }">
          <v-chip
            :color="PHASE_COLOR[item.phase]"
            size="small"
            variant="tonal"
          >{{ PHASE_LABEL[item.phase] }}</v-chip>
        </template>

        <template #[`item.actions`]="{ item }">
          <div class="d-flex justify-end text-no-wrap">
            <v-btn
              aria-label="Ankündigung bearbeiten"
              icon="mdi-pencil-outline"
              size="small"
              variant="text"
              @click="edit(item)"
            />

            <v-btn
              aria-label="Ankündigung löschen"
              icon="mdi-delete-outline"
              size="small"
              variant="text"
              @click="remove(item)"
            />
          </div>
        </template>
      </v-data-table>
    </v-card>

    <AnnouncementDialog
      :key="editing?.id ?? 'new'"
      v-model="open"
      :announcement="editing ?? undefined"
      @saved="load"
    />
  </v-container>
</template>

<script lang="ts" setup>
  // The announcements of the start page (#215): all of them, also expired and planned ones, in a table; created and edited in the
  // announcement dialog. A page instead of the buttons on the start page.
  import type { Announcement } from '@/types/db'
  import { format, parseISO } from 'date-fns'
  import { computed, nextTick, onMounted, ref } from 'vue'
  import AnnouncementDialog from '@/components/announcements/AnnouncementDialog.vue'
  import GroupChip from '@/components/groups/GroupChip.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import FilterChips from '@/components/ui/FilterChips.vue'
  import SearchField from '@/components/ui/SearchField.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { phaseOf } from '@/utils/announcements'
  import { matchesQuery } from '@/utils/search'

  type Phase = 'current' | 'planned' | 'expired'
  const PHASES = [
    { title: 'Alle', value: 'all' },
    { title: 'Aktuell', value: 'current' },
    { title: 'Geplant', value: 'planned' },
    { title: 'Abgelaufen', value: 'expired' },
  ]
  const PHASE_LABEL: Record<Phase, string> = { current: 'aktuell', planned: 'geplant', expired: 'abgelaufen' }
  const PHASE_COLOR: Record<Phase, string | undefined> = { current: 'success', planned: 'info', expired: undefined }

  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notify = useNotify()
  const all = ref<Announcement[]>([])
  const loading = ref(true)
  const query = ref('')
  const phase = ref<'all' | Phase>('all')
  const open = ref(false)
  const editing = ref<Announcement | null>(null)

  const headers = [
    { title: 'Titel', key: 'title', minWidth: '240px' },
    { title: 'Gruppen', key: 'groups', sortable: false },
    { title: 'Sichtbar', key: 'visible_from' },
    { title: 'Status', key: 'phase' },
    { title: '', key: 'actions', sortable: false, align: 'end' as const },
  ]

  const day = (iso: string) => format(parseISO(iso), 'dd.MM.yyyy')

  const shown = computed(() => all.value
    .map(a => ({ ...a, phase: phaseOf(a), group_ids: (a.announcement_groups ?? []).map(g => g.group_id) }))
    .filter(a => phase.value === 'all' || a.phase === phase.value)
    .filter(a => matchesQuery(query.value, [a.title, ...a.group_ids.map(g => organization.groupById.get(g)?.name)])))

  async function load () {
    const { data, error } = await supabase.from('announcements')
      .select('*, announcement_groups(group_id)')
      .eq('organization_id', session.org!.id)
      .order('visible_from', { ascending: false })
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    all.value = data as Announcement[]
  }

  async function create () {
    editing.value = null
    await nextTick()
    open.value = true
  }

  async function edit (a: Announcement) {
    editing.value = a
    await nextTick()
    open.value = true
  }

  async function remove (a: Announcement) {
    if (!(await confirm({ title: `Ankündigung „${a.title}“ löschen`, text: 'Sie verschwindet für alle.' }))) {
      return
    }
    const { error } = await supabase.from('announcements').delete().eq('id', a.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    await load()
  }

  onMounted(load)
</script>
