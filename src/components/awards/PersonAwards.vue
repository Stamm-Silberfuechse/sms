<template>
  <v-card v-if="organization.awards.length > 0 && (awards.length > 0 || canAward)" variant="flat">
    <v-card-item title="Auszeichnungen">
      <template v-if="canAward" #append>
        <AwardDialog :candidates="[candidate]" :organization-id="organizationId" @saved="changed">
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

    <v-card-text>
      <div v-if="current" class="d-flex align-center ga-3 mb-4">
        <AwardBadge
          :badge="current.badge_color"
          :color="trackOf(current).color"
          :kind="trackOf(current).kind"
          :label="current.name"
          :size="64"
        />

        <div>
          <div class="text-title-large font-Quicksand font-weight-bold">{{ current.name }}</div>
          <div class="text-body-medium text-medium-emphasis">{{ trackOf(current).name }} · seit {{ formatDate(heldSince(current.key)!) }}</div>
        </div>
      </div>

      <p v-else class="text-medium-emphasis mb-3">Noch keine Auszeichnung.</p>

      <!-- every track with its stages: reached (with date and event) or still ahead -->
      <div v-for="track in organization.awards" :key="track.key" class="mb-3">
        <div class="text-label-large text-medium-emphasis mb-1">{{ track.name }}</div>

        <div class="d-flex flex-wrap ga-2">
          <div
            v-for="s in track.stages"
            :key="s.key"
            :class="['stage', { 'stage--held': held.has(s.key) }]"
          >
            <AwardBadge
              :badge="s.badge_color"
              :color="track.color"
              :kind="track.kind"
              :muted="!held.has(s.key)"
              :size="36"
            />

            <div class="stage__text">
              <div class="text-body-medium font-weight-medium">{{ s.name }}</div>

              <div v-if="held.get(s.key)" class="text-body-small text-medium-emphasis">
                {{ formatDate(held.get(s.key)!.awarded_on) }}
                <router-link
                  v-if="held.get(s.key)!.event"
                  class="text-primary text-decoration-none"
                  :to="{ name: 'event', params: { id: held.get(s.key)!.event!.id } }"
                >
                  · {{ held.get(s.key)!.event!.title }}
                </router-link>
              </div>
            </div>

            <v-menu v-if="canAward && held.get(s.key)">
              <template #activator="{ props: menu }">
                <v-btn
                  v-bind="menu"
                  aria-label="Mehr"
                  icon="mdi-dots-vertical"
                  size="x-small"
                  variant="text"
                />
              </template>

              <v-list density="compact">
                <AwardDialog :award="held.get(s.key)!" :candidates="[candidate]" :organization-id="organizationId" @saved="changed">
                  <template #activator="{ props: activator }">
                    <v-list-item v-bind="activator" prepend-icon="mdi-pencil-outline" title="Bearbeiten" />
                  </template>
                </AwardDialog>

                <v-list-item prepend-icon="mdi-delete-outline" title="Zurücknehmen" @click="remove(held.get(s.key)!)" />
              </v-list>
            </v-menu>
          </div>
        </div>
      </div>
    </v-card-text>
  </v-card>
</template>

<script lang="ts" setup>
  // A member's Halstücher: the current one big, every track with its stages (reached with date and
  // event). Leaders of the member's groups and awards.write award, edit and take back.
  import type { AwardStage, Event, PersonAward } from '@/types/db'
  import { computed, onMounted, ref } from 'vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { currentStage } from '@/utils/awards'
  import { formatDate } from '@/utils/format'
  import AwardBadge from './AwardBadge.vue'
  import AwardDialog from './AwardDialog.vue'

  type Row = PersonAward & { event: Pick<Event, 'id' | 'title'> | null }

  const props = defineProps<{ personId: string, personName: string, organizationId: string, canAward: boolean }>()
  const emit = defineEmits<{ changed: [] }>()

  const organization = useOrganizationStore()
  const notify = useNotify()
  const awards = ref<Row[]>([])

  const held = computed(() => new Map(awards.value.map(a => [a.stage, a])))
  const current = computed(() => currentStage(awards.value, organization.awardStages))
  const candidate = computed(() => ({ id: props.personId, name: props.personName, stages: awards.value.map(a => a.stage) }))

  const trackOf = (s: AwardStage) => organization.trackByKey.get(s.track) ?? { name: '', color: 'grey', kind: 'halstuch' as const }
  const heldSince = (key: string) => held.value.get(key)?.awarded_on

  async function load () {
    const { data, error } = await supabase.from('person_awards').select('*, event:events(id, title)').eq('person_id', props.personId).order('awarded_on')
    if (error) {
      notify.error(describeError(error))
      return
    }
    awards.value = data as Row[]
  }

  async function changed () {
    await load()
    emit('changed')
  }

  async function remove (a: Row) {
    const stage = organization.stageByKey.get(a.stage)
    if (!(await confirm({ title: `${stage?.name ?? 'Stufe'} zurücknehmen`, text: `${props.personName} hat diese Stufe danach nicht mehr.`, action: 'Zurücknehmen' }))) {
      return
    }
    const { error } = await supabase.from('person_awards').delete().eq('id', a.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Zurückgenommen')
    await changed()
  }

  onMounted(load)
</script>

<style scoped>
.stage {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 4px 6px 8px;
  border-radius: 8px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  min-width: 150px;
}

.stage--held {
  background: rgb(var(--v-theme-surface-light));
}

.stage__text {
  flex: 1;
}
</style>
