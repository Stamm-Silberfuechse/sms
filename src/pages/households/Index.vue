<template>
  <v-container max-width="1400">
    <PageTitle title="Haushalte">
      <HouseholdDialog
        v-if="session.can('persons.write')"
        :organization-id="session.org!.id"
        @created="id => router.push({ name: 'household', params: { id } })"
      />
    </PageTitle>

    <PeopleTabs />

    <v-card variant="flat">
      <ListToolbar>
        <template #search><SearchField v-model="search" /></template>
      </ListToolbar>

      <v-data-table
        v-if="searched.length > 0 || loading"
        class="elevation-0"
        :headers="headers"
        hover
        :items="searched"
        :items-per-page="25"
        :loading="loading"
        loading-text="Lade Haushalte..."
        :row-props="{ class: 'clickable' }"
        :sort-by="[{ key: 'name', order: 'asc' }]"
        @click:row="(_: unknown, row: { item: HouseholdRow }) => router.push({ name: 'household', params: { id: row.item.id } })"
      >
        <template #item.name="{ item }">
          <div class="font-weight-medium py-2">{{ item.name }}</div>

          <div v-if="smAndDown" class="text-body-small text-medium-emphasis">{{ addressOf(item) }}</div>
        </template>

        <template #item.guardians="{ item }">
          <div class="d-flex flex-wrap ga-1">
            <v-chip v-for="p in membersOf(item, 'guardian')" :key="p.id" size="small" variant="tonal">{{ p.first_name }} {{ p.last_name }}</v-chip>
          </div>
        </template>

        <template #item.children="{ item }">
          <div class="d-flex flex-wrap ga-1">
            <v-chip v-for="p in membersOf(item, 'child')" :key="p.id" size="small" variant="tonal">{{ p.first_name }}</v-chip>
          </div>
        </template>

        <template #item.address="{ item }">{{ addressOf(item) || '–' }}</template>
        <template #item.logins="{ item }">{{ item.household_logins[0]?.count ?? 0 }}</template>
      </v-data-table>

      <EmptyState v-else icon="mdi-home-account" :text="search ? 'Keine Haushalte gefunden.' : 'Noch keine Haushalte.'" />
    </v-card>
  </v-container>
</template>

<script lang="ts" setup>
  // The households of the organization with their persons; households are edited here, not on the member pages.
  import type { HouseholdRow } from '@/utils/households'
  import { computed, onMounted, ref } from 'vue'
  import { useRouter } from 'vue-router'
  import { useDisplay } from 'vuetify'
  import HouseholdDialog from '@/components/households/HouseholdDialog.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import PeopleTabs from '@/components/PeopleTabs.vue'
  import EmptyState from '@/components/ui/EmptyState.vue'
  import ListToolbar from '@/components/ui/ListToolbar.vue'
  import SearchField from '@/components/ui/SearchField.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { addressOf, matchesHousehold, membersOf } from '@/utils/households'

  const session = useSessionStore()
  const router = useRouter()
  const notify = useNotify()
  const { smAndDown } = useDisplay()

  const rows = ref<HouseholdRow[]>([])
  const loading = ref(true)
  const search = ref('')
  const searched = computed(() => rows.value.filter(h => matchesHousehold(h, search.value ?? '')))

  const headers = computed(() => [
    { title: 'Haushalt', key: 'name' },
    { title: 'Erziehungsberechtigte', key: 'guardians', sortable: false },
    { title: 'Kinder', key: 'children', sortable: false },
    ...smAndDown.value ? [] : [{ title: 'Adresse', key: 'address', sortable: false }, { title: 'Logins', key: 'logins', sortable: false, align: 'end' as const }],
  ])

  onMounted(async () => {
    const { data, error } = await supabase.from('households')
      .select('*, household_members(role, person:persons(id, first_name, last_name)), household_logins(count)')
      .eq('organization_id', session.org!.id)
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    rows.value = data as unknown as HouseholdRow[]
  })
</script>
