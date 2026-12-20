<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'lists' }" :title="draft.name || 'Neue Liste'">
      <ListExportMenu :columns="columns" :name="draft.name || 'Liste'" :rows="shownRows" :sections="needs.sections" />

      <v-btn
        v-if="canEdit"
        color="primary"
        :loading="saving"
        prepend-icon="mdi-content-save-outline"
        variant="flat"
        @click="save"
      >
        Speichern
      </v-btn>

      <v-menu>
        <template #activator="{ props }">
          <v-btn v-bind="props" aria-label="Mehr" icon="mdi-dots-vertical" variant="text" />
        </template>

        <v-list density="compact">
          <v-list-item prepend-icon="mdi-content-copy" title="Als neue Liste speichern" @click="saveAsNew" />
          <v-list-item v-if="stored && canEdit" prepend-icon="mdi-delete-outline" title="Löschen" @click="remove" />
        </v-list>
      </v-menu>
    </PageTitle>

    <v-card class="mb-4" variant="flat">
      <v-card-text class="setup">
        <v-text-field v-model="draft.name" :disabled="!canEdit" hide-details label="Name" />

        <div class="d-flex flex-wrap align-center ga-2">
          <ColumnPicker v-model="draft.columns" :catalog="catalog">
            <template #activator="{ props }">
              <v-btn v-bind="props" prepend-icon="mdi-view-column-outline" variant="tonal">Spalten ({{ draft.columns.length }})</v-btn>
            </template>
          </ColumnPicker>

          <v-switch
            v-if="canEdit"
            v-model="draft.shared"
            class="ml-2"
            hide-details
            label="Für alle sichtbar, die Listen nutzen"
          />
        </div>
      </v-card-text>
    </v-card>

    <v-card variant="flat">
      <div class="d-flex flex-wrap align-center ga-3 pa-4">
        <SearchField
          v-model="search"
          placeholder="In der Liste suchen"
        />

        <v-spacer />

        <span class="text-body-medium text-medium-emphasis">Vorschau: {{ shownRows.length }} {{ shownRows.length === 1 ? 'Mitglied' : 'Mitglieder' }}</span>
      </div>

      <v-alert v-if="columns.length === 0" class="ma-4" type="info" variant="tonal">Wähle die Spalten der Liste.</v-alert>

      <ListTable
        v-else
        :columns="columns"
        :loading="loading"
        :rows="shownRows"
        :search="search ?? ''"
      />
    </v-card>
  </v-container>
</template>

<script lang="ts" setup>
  import type { ListRow, MemberList } from '@/utils/lists'
  import { computed, onMounted, reactive, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import ColumnPicker from '@/components/lists/ColumnPicker.vue'
  import ListExportMenu from '@/components/lists/ListExportMenu.vue'
  import ListTable from '@/components/lists/ListTable.vue'
  import PageTitle from '@/components/PageTitle.vue'
  // One list: a name and the columns of the member table in the order they should have; saved per login (optionally
  // shared). The preview shows the members with exactly these columns. The data follow the viewer's own access.
  import SearchField from '@/components/ui/SearchField.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { loadMembers, needsOf } from '@/utils/listData'
  import { columnCatalog, PRESETS } from '@/utils/lists'

  const route = useRoute()
  const router = useRouter()
  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notify = useNotify()

  const stored = ref<MemberList | null>(null)
  const draft = reactive({ name: '', shared: false, columns: [] as string[] })
  const rows = ref<ListRow[]>([])
  const loading = ref(true)
  const saving = ref(false)
  const search = ref<string | null>('')

  const catalog = computed(() => columnCatalog({
    fields: organization.fields,
    groups: organization.groupById,
    stages: organization.awardStages,
    tracks: organization.trackByKey,
  }))
  const byKey = computed(() => new Map(catalog.value.map(c => [c.key, c])))
  const columns = computed(() => draft.columns.flatMap(k => byKey.value.get(k) ? [byKey.value.get(k)!] : []))
  const shownRows = computed(() => rows.value.filter(r => ['applicant', 'active', 'paused'].includes(r.person.status)))
  // encrypted data (health, bank) is fetched only when a column needs it
  const needs = computed(() => needsOf(draft.columns, `Liste: ${draft.name || 'ohne Namen'}`))
  const needsKey = computed(() => needs.value.sections.join(','))
  const loadedNeeds = ref('')
  const canEdit = computed(() => !stored.value || stored.value.created_by === session.me?.account_id || session.can('org.admin'))

  async function loadRows () {
    loading.value = true
    try {
      rows.value = await loadMembers(session.org!.id, needs.value)
      loadedNeeds.value = needsKey.value
    } catch (error) {
      notify.error(describeError(error as Error))
    } finally {
      loading.value = false
    }
  }

  async function init () {
    const id = String(route.params.id)
    if (id === 'neu') {
      // a new list, optionally from a ready-made starting point (?vorlage=<preset key>) or as a copy of a list (?kopie=<id>)
      const preset = PRESETS.find(p => p.key === String(route.query.vorlage ?? ''))
      const copyOf = String(route.query.kopie ?? '')
      if (copyOf) {
        const { data } = await supabase.from('member_lists').select('name, columns').eq('id', copyOf).maybeSingle()
        draft.columns = [...(data?.columns ?? [])]
        draft.name = data ? `${data.name} (Kopie)` : ''
      } else {
        draft.columns = [...(preset?.columns ?? ['last_name', 'first_name', 'groups'])]
        draft.name = preset?.name ?? ''
      }
    } else {
      const { data, error } = await supabase.from('member_lists').select('*').eq('id', id).maybeSingle()
      if (error || !data) {
        notify.error(error ? describeError(error) : 'Diese Liste gibt es nicht (mehr).')
        loading.value = false
        return
      }
      stored.value = data as MemberList
      Object.assign(draft, { name: data.name, shared: data.shared, columns: [...data.columns] })
    }
    await loadRows()
    // columns of the catalog that don't exist (e.g. fields of another organization) are dropped
    draft.columns = draft.columns.filter(k => byKey.value.has(k))
  }

  const row = () => ({ name: draft.name.trim() || 'Liste', shared: draft.shared, columns: draft.columns })

  async function save () {
    saving.value = true
    const res = stored.value
      ? await supabase.from('member_lists').update(row()).eq('id', stored.value.id).select('*').single()
      : await supabase.from('member_lists').insert({ ...row(), organization_id: session.org!.id }).select('*').single()
    saving.value = false
    if (res.error) {
      notify.error(describeError(res.error))
      return
    }
    stored.value = res.data as MemberList
    draft.name = res.data.name
    notify.success('Gespeichert')
    if (route.params.id === 'neu') {
      router.replace({ name: 'list', params: { id: res.data.id } })
    }
  }

  async function saveAsNew () {
    const { data, error } = await supabase.from('member_lists')
      .insert({ ...row(), name: `${draft.name || 'Liste'} (Kopie)`, shared: false, organization_id: session.org!.id })
      .select('id')
      .single()
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Gespeichert')
    router.push({ name: 'list', params: { id: data.id } })
  }

  async function remove () {
    if (!(await confirm({ title: `„${stored.value!.name}“ löschen?`, action: 'Löschen' }))) {
      return
    }
    const { error } = await supabase.from('member_lists').delete().eq('id', stored.value!.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Gelöscht')
    router.replace({ name: 'lists' })
  }

  // a column with encrypted data was added: fetch it
  watch(needsKey, key => {
    if (key !== loadedNeeds.value && !loading.value && route.name === 'list') {
      loadRows()
    }
  })

  // a different list in the same component (after "save as")
  watch(() => route.params.id, (id, old) => {
    if (id && id !== old && route.name === 'list' && !(old === 'neu' && stored.value?.id === id)) {
      stored.value = null
      init()
    }
  })

  onMounted(init)
</script>

<style scoped>
.setup {
  display: grid;
  grid-template-columns: minmax(0, 360px) minmax(0, 1fr);
  gap: 12px 16px;
  align-items: center;
}

@media (max-width: 799px) {
  .setup {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
