<template>
  <v-card v-if="organization.awards.length > 0 && (rows.length > 0 || canAward)" variant="flat">
    <v-card-item title="Auszeichnungen">
      <v-card-subtitle>bei diesem Termin verliehen</v-card-subtitle>

      <template v-if="canAward" #append>
        <AwardDialog
          :candidates="candidates"
          :fixed-event="event"
          :organization-id="event.organization_id"
          @open="loadCandidates"
          @saved="load"
        >
          <template #activator="{ props: activator }">
            <v-btn
              v-bind="activator"
              color="primary"
              prepend-icon="mdi-plus"
              size="small"
              variant="tonal"
            >Verleihen</v-btn>
          </template>
        </AwardDialog>
      </template>
    </v-card-item>

    <v-list v-if="rows.length > 0" density="compact">
      <v-list-item
        v-for="r in rows"
        :key="r.id"
        :subtitle="stageName(r.stage)"
        :title="r.person ? `${r.person.first_name} ${r.person.last_name}` : ''"
        :to="r.person ? { name: 'member', params: { id: r.person.id } } : undefined"
      >
        <template #prepend>
          <AwardBadge
            :badge="stageOf(r.stage)?.badge_color"
            class="mr-3"
            :color="trackColor(r.stage)"
            :kind="trackKind(r.stage)"
            :size="32"
          />
        </template>
      </v-list-item>
    </v-list>

    <v-card-text v-else class="text-medium-emphasis pt-0">Noch keine.</v-card-text>
  </v-card>
</template>

<script lang="ts" setup>
  // Halstücher awarded at an event, and awarding them to several participants at once (those who
  // took part or registered, and the members of the event's groups).
  import type { Event, PersonAward } from '@/types/db'
  import { computed, onMounted, ref } from 'vue'
  import { supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { stageLabel } from '@/utils/awards'
  import { withDescendants } from '@/utils/groups'
  import AwardBadge from './AwardBadge.vue'
  import AwardDialog from './AwardDialog.vue'

  type PersonRef = { id: string, first_name: string, last_name: string } | null
  type Row = PersonAward & { person: PersonRef }

  const props = defineProps<{ event: Event & { groups: string[] } }>()

  const organization = useOrganizationStore()
  const session = useSessionStore()
  const rows = ref<Row[]>([])
  const candidates = ref<{ id: string, name: string, stages: string[] }[]>([])

  const canAward = computed(() => session.can('awards.write') || props.event.groups.some(g => session.ledGroups.has(g)))
  const stageOf = (key: string) => organization.stageByKey.get(key)
  const trackKind = (key: string) => organization.trackByKey.get(stageOf(key)?.track ?? '')?.kind ?? 'halstuch'
  const trackColor = (key: string) => organization.trackByKey.get(stageOf(key)?.track ?? '')?.color ?? 'grey'
  const stageName = (key: string) => stageLabel(stageOf(key), organization.trackByKey.get(stageOf(key)?.track ?? ''))

  async function load () {
    const { data } = await supabase.from('person_awards').select('*, person:persons(id, first_name, last_name)').eq('event_id', props.event.id).order('awarded_on')
    rows.value = (data ?? []) as Row[]
  }

  /** participants first (registered or ticked), then the members of the event's groups */
  async function loadCandidates () {
    const groupIds = withDescendants(organization.tree, props.event.groups)
    const select = 'person:persons(id, first_name, last_name)'
    const [registered, attended, members] = await Promise.all([
      supabase.from('event_registrations').select(`person_id, ${select}`).eq('event_id', props.event.id).eq('status', 'registered').not('person_id', 'is', null),
      supabase.from('event_attendance').select(`person_id, ${select}`).eq('event_id', props.event.id).eq('attended', true),
      groupIds.length > 0 ? supabase.from('group_memberships').select(`person_id, ${select}`).in('group_id', groupIds) : Promise.resolve({ data: [] }),
    ])
    const byId = new Map<string, { id: string, name: string, stages: string[] }>()
    for (const r of [...registered.data ?? [], ...attended.data ?? [], ...members.data ?? []] as unknown as { person: PersonRef }[]) {
      if (r.person && !byId.has(r.person.id)) {
        byId.set(r.person.id, { id: r.person.id, name: `${r.person.first_name} ${r.person.last_name}`, stages: [] })
      }
    }
    // what they have already (to skip)
    const { data: held } = byId.size > 0
      ? await supabase.from('person_awards').select('person_id, stage').in('person_id', [...byId.keys()])
      : { data: [] }
    for (const h of held ?? []) {
      byId.get(h.person_id as string)?.stages.push(h.stage as string)
    }
    candidates.value = [...byId.values()]
  }

  onMounted(load)
</script>
