<template>
  <v-card v-if="rows.length > 0" variant="flat">
    <v-card-item title="Angemeldet für" />

    <v-list class="pt-0" lines="two">
      <v-list-item
        v-for="r in rows"
        :key="r.id"
        :subtitle="`${formatRange(r.event)} · ${STATUS_LABELS[r.status]}${r.paid ? ', bezahlt' : ''}`"
        :title="r.event.title"
        :to="{ name: 'event', params: { id: r.event.id } }"
      >
        <template #prepend>
          <v-icon :color="r.status === 'registered' ? 'primary' : undefined" icon="mdi-calendar-check-outline" />
        </template>
      </v-list-item>
    </v-list>
  </v-card>
</template>

<script lang="ts" setup>
  import type { Event, EventRegistration } from '@/types/db'
  import { onMounted, ref } from 'vue'
  import { supabase } from '@/plugins/supabase'
  import { formatRange } from '@/utils/events'
  import { STATUS_LABELS } from '@/utils/registrations'

  const props = defineProps<{ personId: string }>()

  type Row = Pick<EventRegistration, 'id' | 'status' | 'paid'> & { event: Pick<Event, 'id' | 'title' | 'starts_at' | 'ends_at' | 'all_day'> }
  const rows = ref<Row[]>([])

  // upcoming events this person is registered for (not cancelled), soonest first; the past is in the history
  onMounted(async () => {
    const { data } = await supabase.from('event_registrations')
      .select('id, status, paid, event:events!inner(id, title, starts_at, ends_at, all_day)')
      .eq('person_id', props.personId)
      .neq('status', 'cancelled')
      .gte('event.starts_at', new Date().toISOString())
    rows.value = ((data ?? []) as unknown as Row[]).filter(r => r.event).toSorted((a, b) => a.event.starts_at.localeCompare(b.event.starts_at))
  })
</script>
