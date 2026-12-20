<template>
  <v-card v-if="tickets.length > 0" data-test="my-tickets" variant="flat">
    <v-card-item subtitle="Was du über den Feedback-Button gemeldet hast und was die Entwicklung dazu sagt" title="Mein Feedback" />

    <v-list lines="three">
      <v-list-item v-for="t in tickets" :key="t.id">
        <template #prepend>
          <v-icon :icon="kindIcon(t.kind)" />
        </template>

        <v-list-item-title class="text-wrap">{{ t.message }}</v-list-item-title>

        <v-list-item-subtitle class="text-wrap">
          <v-chip class="mr-2" :color="statusColor(t.status)" size="x-small" variant="tonal">{{ statusTitle(t.status) }}</v-chip>
          {{ format(parseISO(t.created_at), 'dd.MM.yyyy') }}
          <div v-if="t.answer" class="answer mt-1">Antwort: {{ t.answer }}</div>
        </v-list-item-subtitle>
      </v-list-item>
    </v-list>
  </v-card>
</template>

<script lang="ts" setup>
  // The own feedback tickets with the developers' answers (#271), in Mein Konto; only shown when there are any.
  import type { Ticket } from '@/types/db'
  import { format, parseISO } from 'date-fns'
  import { onMounted, ref } from 'vue'
  import { supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { kindIcon, statusColor, statusTitle } from '@/utils/tickets'

  const session = useSessionStore()
  const tickets = ref<Ticket[]>([])

  onMounted(async () => {
    const { data } = await supabase.from('tickets')
      .select('*')
      .eq('organization_id', session.org!.id)
      .eq('created_by', session.me!.account_id)
      .order('created_at', { ascending: false })
    tickets.value = (data ?? []) as Ticket[]
  })
</script>

<style scoped>
.answer {
  white-space: pre-wrap;
}
</style>
