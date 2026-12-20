<template>
  <v-card v-if="rows.length > 0" data-test="attendance-card" variant="flat">
    <v-card-item :subtitle="`${total} Termine seit Jahresbeginn`" title="Dabei gewesen">
      <template #append>
        <v-btn
          aria-label="Alle anzeigen"
          icon="mdi-arrow-expand"
          size="small"
          variant="text"
          @click="open = true"
        />
      </template>
    </v-card-item>

    <v-card-text class="d-flex flex-column ga-3 pt-0">
      <v-sheet
        v-for="r in shown"
        :key="r.title"
        border
        class="bar-row pa-3"
        rounded="lg"
        tag="button"
        type="button"
        @click="open = true"
      >
        <span class="d-flex justify-space-between ga-3 text-body-medium">
          <span class="text-truncate">{{ r.title }}</span>
          <span class="text-medium-emphasis">{{ r.count }}×</span>
        </span>

        <v-progress-linear
          color="primary"
          height="8"
          :model-value="(r.count / max) * 100"
          rounded
        />
      </v-sheet>

      <v-btn
        v-if="rows.length > LIMIT"
        class="align-self-start"
        size="small"
        variant="text"
        @click="open = true"
      >Alle {{ rows.length }} Arten anzeigen</v-btn>
    </v-card-text>

    <v-dialog v-model="open" max-width="560" scrollable>
      <v-card :subtitle="`${total} Termine seit Jahresbeginn`" title="Dabei gewesen">
        <v-card-text>
          <div v-for="r in rows" :key="r.title" class="mb-4">
            <div class="d-flex justify-space-between text-title-small">
              <span>{{ r.title }}</span>
              <span class="text-medium-emphasis">{{ r.count }}×</span>
            </div>

            <v-progress-linear
              class="my-1"
              color="primary"
              height="6"
              :model-value="(r.count / max) * 100"
              rounded
            />

            <div class="d-flex flex-wrap ga-1">
              <v-chip
                v-for="d in r.dates"
                :key="d.id"
                size="x-small"
                :to="{ name: 'event', params: { id: d.id } }"
                variant="tonal"
              >{{ d.label }}</v-chip>
            </div>
          </div>
        </v-card-text>

        <v-card-actions>
          <v-spacer />
          <v-btn @click="open = false">Schließen</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-card>
</template>

<script lang="ts" setup>
  // How often a member was ticked as present this year (events without registration, e.g. Gruppenstunden),
  // per kind of event, as bars; a click opens everything with the dates. Only for the leaders (attendance.read
  // or leading the person); members and families don't see how often they came (row-level security as well).
  import { format, parseISO, startOfYear } from 'date-fns'
  import { computed, onMounted, ref } from 'vue'
  import { supabase } from '@/plugins/supabase'

  type Row = { title: string, count: number, dates: Array<{ id: string, label: string }> }

  const LIMIT = 5
  const props = defineProps<{ personId: string }>()
  const rows = ref<Row[]>([])
  const open = ref(false)
  const total = computed(() => rows.value.reduce((n, r) => n + r.count, 0))
  const max = computed(() => Math.max(1, ...rows.value.map(r => r.count)))
  const shown = computed(() => rows.value.slice(0, LIMIT))

  onMounted(async () => {
    const { data } = await supabase.from('event_attendance')
      .select('event:events!inner(id, title, starts_at)')
      .eq('person_id', props.personId)
      .eq('attended', true)
      .gte('event.starts_at', startOfYear(new Date()).toISOString())
      .order('starts_at', { referencedTable: 'events' })
    const byTitle = new Map<string, Row>()
    for (const a of (data ?? []) as unknown as Array<{ event: { id: string, title: string, starts_at: string } | null }>) {
      if (a.event) {
        // "Gruppenstunde Meute Wölfe 2027" style titles stay as they are: one row per title
        const row = byTitle.get(a.event.title) ?? { title: a.event.title, count: 0, dates: [] }
        row.count++
        row.dates.push({ id: a.event.id, label: format(parseISO(a.event.starts_at), 'dd.MM.') })
        byTitle.set(a.event.title, row)
      }
    }
    rows.value = [...byTitle.values()].toSorted((a, b) => b.count - a.count)
  })
</script>

<style scoped>
/* a box like the households: white with a thin border, a button underneath */
.bar-row {
  display: block;
  width: 100%;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
</style>
