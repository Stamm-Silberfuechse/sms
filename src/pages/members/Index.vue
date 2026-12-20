<template>
  <v-container max-width="1400">
    <PageTitle title="Mitglieder">
      <ListExportMenu
        v-if="view"
        :columns="viewColumns"
        :name="view.name"
        :rows="viewShown"
        :sections="viewNeeds.sections"
        subtitle="Mitglieder"
      />

      <v-btn
        v-else
        :disabled="filtered.length === 0"
        prepend-icon="mdi-file-delimited-outline"
        variant="tonal"
        @click="exportCsv"
      >
        Export
      </v-btn>

      <PersonNewDialog v-if="session.can('persons.write')" @created="onCreated" />
    </PageTitle>

    <PeopleTabs />

    <v-card variant="flat">
      <div class="d-flex flex-wrap align-center ga-3 pa-4">
        <SearchField
          v-model="search"
        />

        <v-select
          v-if="views.length > 0"
          v-model="viewId"
          density="compact"
          hide-details
          item-title="title"
          item-value="value"
          :items="viewItems"
          label="Ansicht"
          max-width="240"
          prepend-inner-icon="mdi-table-large"
        />

        <FilterChips
          v-model="statusFilter"
          :items="[
            { title: 'Mitglieder', value: 'members' },
            { title: 'Ehemalige', value: 'former' },
            { title: 'Kein Mitglied', value: 'none' },
            { title: 'Alle', value: 'all' },
          ]"
          mandatory
        />

        <v-spacer />

        <div class="d-flex flex-wrap ga-2">
          <v-chip
            v-for="kind in organization.kinds"
            :key="kind.key"
            :color="kindFilter.includes(kind.key) ? kind.color : undefined"
            :variant="kindFilter.includes(kind.key) ? 'flat' : 'tonal'"
            @click="toggleKind(kind.key)"
          >
            {{ kind.name }}
          </v-chip>
        </div>
      </div>

      <ListTable
        v-if="view"
        :columns="viewColumns"
        :loading="viewLoading"
        :rows="viewShown"
      />

      <v-data-table
        v-else
        class="elevation-0"
        :headers="headers"
        hover
        :items="searched"
        :items-per-page="25"
        :loading="loading"
        loading-text="Lade Mitglieder..."
        no-data-text="Keine Personen gefunden."
        :row-props="{ class: 'clickable' }"
        :sort-by="[{ key: 'last_name', order: 'asc' }]"
        @click:row="(_: unknown, row: { item: Row }) => open(row.item)"
      >
        <template #item.last_name="{ item }">
          <div class="d-flex align-center ga-3 py-2">
            <PersonAvatar :first-name="item.first_name" :last-name="item.last_name" :photo-path="item.photo_path" />

            <div>
              <div class="font-weight-medium">{{ item.last_name }}, {{ item.first_name }}</div>
              <div v-if="item.nickname" class="text-body-small text-medium-emphasis">„{{ item.nickname }}“</div>

              <div v-if="smAndDown" class="text-body-small text-medium-emphasis">
                <span v-if="item.member_no">Nr. {{ item.member_no }}</span>
                <span v-if="item.age !== null"> · {{ item.age }} Jahre</span>
                <span v-if="item.status !== 'active'"> · {{ STATUS_LABELS[item.status].label }}</span>
              </div>
            </div>
          </div>
        </template>

        <template #item.groups="{ item }">
          <div class="d-flex flex-wrap ga-1">
            <GroupChip
              v-for="m in item.group_memberships"
              :key="m.group_id"
              :group-id="m.group_id"
              :leader="m.function === 'leader'"
            />
          </div>
        </template>

        <template #item.status="{ item }">
          <StatusChip :status="item.status" />
        </template>
      </v-data-table>
    </v-card>
  </v-container>
</template>

<script lang="ts" setup>
  import type { GroupMembership, Person } from '@/types/db'
  import type { ListRow, MemberList } from '@/utils/lists'
  import { computed, onMounted, ref, watch } from 'vue'
  import { useRouter } from 'vue-router'
  import { useDisplay } from 'vuetify'
  import GroupChip from '@/components/groups/GroupChip.vue'
  import ListExportMenu from '@/components/lists/ListExportMenu.vue'
  import ListTable from '@/components/lists/ListTable.vue'
  import PersonAvatar from '@/components/members/PersonAvatar.vue'
  import PersonNewDialog from '@/components/members/PersonNewDialog.vue'
  import StatusChip from '@/components/members/StatusChip.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import PeopleTabs from '@/components/PeopleTabs.vue'
  import FilterChips from '@/components/ui/FilterChips.vue'
  import SearchField from '@/components/ui/SearchField.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { STATUS_LABELS } from '@/types/db'
  import { download, toCsv } from '@/utils/csv'
  import { age, formatDate } from '@/utils/format'
  import { loadMembers, needsOf } from '@/utils/listData'
  import { columnCatalog } from '@/utils/lists'
  import { matchesQuery } from '@/utils/search'

  type Row = Pick<Person, 'id' | 'member_no' | 'status' | 'first_name' | 'last_name' | 'nickname' | 'birthday' | 'photo_path'> & {
    group_memberships: Pick<GroupMembership, 'group_id' | 'function'>[]
    age: number | null
    groupNames: string
  }

  const session = useSessionStore()
  const organization = useOrganizationStore()
  const router = useRouter()
  const notify = useNotify()

  const rows = ref<Row[]>([])
  const loading = ref(true)
  const search = ref<string | null>('')
  const statusFilter = ref<'members' | 'former' | 'none' | 'all'>('members')
  const kindFilter = ref<string[]>([])

  // on phones only name and groups; number, age and status move under the name
  const { smAndDown } = useDisplay()
  const headers = computed(() => smAndDown.value
    ? [
      { title: 'Name', key: 'last_name' },
      { title: 'Gruppen', key: 'groups', sortable: false },
    ]
    : [
      { title: 'Nr.', key: 'member_no', width: 80 },
      { title: 'Name', key: 'last_name' },
      { title: 'Alter', key: 'age', width: 90 },
      { title: 'Gruppen', key: 'groups', sortable: false },
      { title: 'Status', key: 'status', width: 140 },
    ])

  const filtered = computed(() => rows.value.filter(r => {
    const status = statusFilter.value === 'all'
      || (statusFilter.value === 'members' && ['applicant', 'active', 'paused'].includes(r.status))
      || r.status === statusFilter.value
    const kind = kindFilter.value.length === 0 || r.group_memberships.some(m =>
      kindFilter.value.includes(organization.groupById.get(m.group_id)?.kind ?? ''))
    return status && kind
  }))

  // the search field looks at number, names, Fahrtenname and groups (Vuetify's own search only sees column keys)
  const searched = computed(() => filtered.value.filter(r =>
    matchesQuery(search.value, [r.member_no, r.first_name, r.last_name, r.nickname, r.groupNames])))

  // "Ansicht": the standard columns or a saved list (Mitglieder → Listen), i.e. other columns in a chosen order
  const VIEW_KEY = 'sms.memberView'
  const views = ref<MemberList[]>([])
  const viewId = ref('standard')
  const viewRows = ref<ListRow[]>([])
  const viewLoading = ref(false)
  const loadedSections = ref('')
  const view = computed(() => views.value.find(v => v.id === viewId.value) ?? null)
  const viewItems = computed(() => [{ title: 'Standard', value: 'standard' }, ...views.value.map(v => ({ title: v.name, value: v.id }))])
  const catalog = computed(() => columnCatalog({
    fields: organization.fields, groups: organization.groupById, stages: organization.awardStages, tracks: organization.trackByKey,
  }))
  const viewColumns = computed(() => (view.value?.columns ?? []).flatMap(k => catalog.value.find(c => c.key === k) ?? []))
  const viewNeeds = computed(() => needsOf(view.value?.columns ?? [], `Ansicht: ${view.value?.name ?? ''}`))
  const filteredIds = computed(() => new Set(searched.value.map(r => r.id)))
  const viewShown = computed(() => viewRows.value.filter(r => filteredIds.value.has(r.id)))

  async function loadView () {
    if (!view.value) {
      return
    }
    viewLoading.value = true
    try {
      viewRows.value = await loadMembers(session.org!.id, viewNeeds.value)
      loadedSections.value = viewNeeds.value.sections.join(',')
    } catch (error) {
      notify.error(describeError(error as Error))
    } finally {
      viewLoading.value = false
    }
  }

  // the chosen view is remembered per browser
  watch(viewId, id => {
    try {
      localStorage.setItem(VIEW_KEY, id)
    } catch {
      // private window or blocked storage: the view just isn't remembered
    }
    loadView()
  })

  async function loadViews () {
    const { data } = await supabase.from('member_lists').select('*').eq('organization_id', session.org!.id).order('name')
    views.value = (data ?? []) as MemberList[]
    let saved = 'standard'
    try {
      saved = localStorage.getItem(VIEW_KEY) ?? 'standard'
    } catch {
      saved = 'standard'
    }
    if (views.value.some(v => v.id === saved)) {
      viewId.value = saved
    }
  }

  function toggleKind (key: string) {
    kindFilter.value = kindFilter.value.includes(key)
      ? kindFilter.value.filter(k => k !== key)
      : [...kindFilter.value, key]
  }

  /** the list as it is filtered and searched right now, with contact details */
  async function exportCsv () {
    const shown = searched.value
    const { data } = await supabase.from('persons').select('id, email, mobile, phone').in('id', shown.map(r => r.id))
    const contact = new Map((data ?? []).map(p => [p.id as string, p]))
    const csv = toCsv(
      ['Nr.', 'Nachname', 'Vorname', 'Fahrtenname', 'Geburtstag', 'Alter', 'Status', 'Gruppen', 'E-Mail', 'Mobil', 'Telefon'],
      shown.map(r => [
        r.member_no, r.last_name, r.first_name, r.nickname, r.birthday ? formatDate(r.birthday) : '', r.age,
        STATUS_LABELS[r.status].label, r.groupNames, contact.get(r.id)?.email, contact.get(r.id)?.mobile, contact.get(r.id)?.phone,
      ]))
    download(`mitglieder-${new Date().toISOString().slice(0, 10)}.csv`, csv)
    notify.success(`${shown.length} Personen exportiert`)
  }

  function open (row: Row) {
    router.push({ name: 'member', params: { id: row.id } })
  }

  function onCreated (id: string) {
    router.push({ name: 'member', params: { id } })
  }

  onMounted(async () => {
    loadViews()
    const { data, error } = await supabase.from('persons')
      .select('id, member_no, status, first_name, last_name, nickname, birthday, photo_path, group_memberships(group_id, function)')
      .eq('organization_id', session.org!.id)
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    rows.value = (data as Omit<Row, 'age' | 'groupNames'>[]).map(p => ({
      ...p,
      age: age(p.birthday),
      groupNames: p.group_memberships.map(m => organization.groupById.get(m.group_id)?.name ?? '').join(', '),
    }))
  })
</script>
