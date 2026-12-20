<template>
  <v-data-table
    class="list-table"
    density="compact"
    :headers="headers"
    hover
    :items="shown"
    :items-per-page="100"
    :items-per-page-options="[50, 100, 250, -1]"
    :loading="loading"
    loading-text="Lädt …"
    multi-sort
    no-data-text="Keine Einträge"
    @click:row="(_e: unknown, { item }: { item: ListRow }) => router.push({ name: 'member', params: { id: item.person.id } })"
  />
</template>

<script lang="ts" setup>
  // The member table with the columns of a list (in their order); a click opens the member.
  import type { ColumnDef, ListRow } from '@/utils/lists'
  import { computed } from 'vue'
  import { useRouter } from 'vue-router'
  import { displayValue } from '@/utils/lists'

  const props = defineProps<{ columns: ColumnDef[], rows: ListRow[], loading?: boolean, search?: string }>()
  const router = useRouter()

  function compare (c: ColumnDef, a: ListRow, b: ListRow): number {
    const x = c.value(a)
    const y = c.value(b)
    if (x === null || x === '') {
      return 1
    }
    if (y === null || y === '') {
      return -1
    }
    return typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'de')
  }

  // the search looks at what the table shows (the columns' texts), not at the raw rows
  const shown = computed(() => {
    const q = (props.search ?? '').trim().toLowerCase()
    return q ? props.rows.filter(r => props.columns.some(c => displayValue(c, c.value(r)).toLowerCase().includes(q))) : props.rows
  })

  const headers = computed(() => props.columns.map(c => ({
    title: c.label,
    key: c.key,
    value: (row: ListRow) => displayValue(c, c.value(row)),
    sortRaw: (a: ListRow, b: ListRow) => compare(c, a, b),
  })))
</script>

<style scoped>
.list-table :deep(tbody tr) {
  cursor: pointer;
}

.list-table :deep(td) {
  white-space: pre-line;
}
</style>
