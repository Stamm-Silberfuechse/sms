<template>
  <v-container max-width="1400">
    <PageTitle title="Organigramm" />

    <PeopleTabs v-if="inPeople" />

    <p v-if="canEdit" class="text-medium-emphasis mb-4">
      Die Gruppen und ihre Leitungen kommen aus der Gruppenverwaltung. Weitere Ämter (Stammesführung, Kassenwart ...) trägst du hier mit „+ Amt“ ein.
    </p>

    <v-progress-linear v-if="loading" indeterminate />

    <div v-else-if="chart" class="org-scroll" data-test="org-chart">
      <ul class="org-chart">
        <OrgChartNode
          :editable="canEdit"
          :node="chart"
          @add="add"
          @edit="edit"
        />
      </ul>
    </div>

    <OfficeDialog
      v-model="dialog"
      :group-id="dialogGroup"
      :group-name="dialogGroup ? organization.groupById.get(dialogGroup)?.name : (chart?.name ?? '')"
      :office="dialogOffice"
      @saved="load"
    />
  </v-container>
</template>

<script lang="ts" setup>
  import type { ChartData, OfficeRow } from '@/utils/orgchart'
  import { computed, ref, watch } from 'vue'
  import { useRoute } from 'vue-router'
  import OfficeDialog from '@/components/orgchart/OfficeDialog.vue'
  import OrgChartNode from '@/components/orgchart/OrgChartNode.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import PeopleTabs from '@/components/PeopleTabs.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { buildChart } from '@/utils/orgchart'

  // One page, two addresses: as a tab of the member pages (editable with groups.write) and, for logins that don't see
  // the member pages, as a page of its own (read only).
  const route = useRoute()
  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notify = useNotify()

  const inPeople = computed(() => route.name === 'org-chart' && (session.can('persons.read') || session.isLeader))
  const canEdit = computed(() => inPeople.value && session.can('groups.write'))

  const data = ref<ChartData>({ positions: [], leaders: [] })
  const loading = ref(true)
  const chart = computed(() => loading.value ? null : buildChart(organization.tree, data.value, session.org?.name ?? ''))

  async function load () {
    const { data: result, error } = await supabase.rpc('org_chart', { org: session.org!.id })
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    data.value = result as unknown as ChartData
  }
  watch(() => session.org?.id, id => id && load(), { immediate: true })

  const dialog = ref(false)
  const dialogGroup = ref<string | null>(null)
  const dialogOffice = ref<OfficeRow | null>(null)

  function add (groupId: string | null) {
    dialogOffice.value = null
    dialogGroup.value = groupId
    dialog.value = true
  }

  function edit (office: OfficeRow) {
    dialogOffice.value = office
    dialogGroup.value = office.group_id
    dialog.value = true
  }
</script>

<style scoped>
.org-scroll {
  overflow-x: auto;
  padding-bottom: 16px;
  --org-line: rgb(var(--v-theme-on-surface-variant));
}

.org-chart {
  display: flex;
  justify-content: center;
  min-width: max-content;
  margin: 0;
  padding: 0;
}

@media (max-width: 959px) {
  .org-chart {
    display: block;
    min-width: 0;
  }
}
</style>
