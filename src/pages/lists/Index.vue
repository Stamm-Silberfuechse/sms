<template>
  <v-container max-width="1400">
    <PageTitle title="Listen">
      <v-btn color="primary" prepend-icon="mdi-plus" :to="{ name: 'list', params: { id: 'neu' } }" variant="flat">Neue Liste</v-btn>
    </PageTitle>

    <PeopleTabs />

    <v-alert class="mb-4" density="compact" type="info" variant="tonal">
      Eine Liste legt fest, welche Spalten die Mitgliedertabelle zeigt und in welcher Reihenfolge. Auf der Seite „Mitglieder“ wählst du sie unter „Ansicht“.
    </v-alert>

    <v-row>
      <v-col cols="12" md="7">
        <v-card variant="flat">
          <v-card-item subtitle="Gespeicherte Spalten-Ansichten; geteilte sehen alle, die Listen nutzen" title="Meine und geteilte Listen" />

          <v-list v-if="lists.length > 0" lines="two">
            <v-list-item
              v-for="l in lists"
              :key="l.id"
              :subtitle="`${l.columns.length} Spalten`"
              :title="l.name"
              :to="{ name: 'list', params: { id: l.id } }"
            >
              <template #prepend><v-icon icon="mdi-table-large" /></template>

              <template #append>
                <v-chip v-if="l.shared" class="mr-1" size="small" variant="tonal">geteilt</v-chip>
                <span v-if="l.created_by !== session.me?.account_id" class="text-body-small text-medium-emphasis">{{ names.get(l.created_by ?? '') }}</span>
              </template>
            </v-list-item>
          </v-list>

          <v-card-text v-else-if="!loading" class="text-medium-emphasis">
            Noch keine gespeicherten Listen. Fang mit einem Beispiel rechts an.
          </v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12" md="5">
        <v-card variant="flat">
          <v-card-item subtitle="Spalten als Ausgangspunkt für eine neue Liste" title="Beispiele" />

          <v-list lines="two">
            <v-list-item
              v-for="p in PRESETS"
              :key="p.key"
              :subtitle="p.description"
              :title="p.name"
              :to="{ name: 'list', params: { id: 'neu' }, query: { vorlage: p.key } }"
            >
              <template #prepend><v-icon icon="mdi-table-star" /></template>
            </v-list-item>
          </v-list>
        </v-card>
      </v-col>
    </v-row>
  </v-container>
</template>

<script lang="ts" setup>
  // The saved lists (column configurations of the member table) and ready-made starting points.
  import type { MemberList } from '@/utils/lists'
  import { onMounted, ref } from 'vue'
  import PageTitle from '@/components/PageTitle.vue'
  import PeopleTabs from '@/components/PeopleTabs.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { PRESETS } from '@/utils/lists'

  const session = useSessionStore()
  const notify = useNotify()
  const lists = ref<MemberList[]>([])
  const names = ref(new Map<string, string>())
  const loading = ref(true)

  onMounted(async () => {
    const res = await supabase.from('member_lists').select('*').eq('organization_id', session.org!.id).order('name')
    loading.value = false
    if (res.error) {
      notify.error(describeError(res.error))
      return
    }
    lists.value = res.data as MemberList[]
    const ids = [...new Set(lists.value.map(l => l.created_by).filter((x): x is string => !!x))]
    if (ids.length > 0) {
      const { data } = await supabase.rpc('account_names', { ids })
      names.value = new Map(((data ?? []) as Array<{ id: string, name: string }>).map(n => [n.id, n.name]))
    }
  })
</script>
