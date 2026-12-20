<template>
  <v-card v-if="households.length > 0 || canManage" variant="flat">
    <v-card-item :title="households.length > 1 ? 'Haushalte' : 'Haushalt'" />

    <v-card-text class="pt-0">
      <div v-if="households.length > 0" class="d-flex flex-column ga-3">
        <v-sheet
          v-for="h in households"
          :key="h.household.id"
          border
          class="pa-3"
          rounded="lg"
        >
          <div class="d-flex align-start">
            <div class="flex-grow-1">
              <div class="text-title-medium">{{ h.household.name }}</div>
              <div class="text-body-small text-medium-emphasis">{{ ROLE_LABELS[h.role] }}</div>
            </div>

            <v-btn
              v-if="canOpen"
              prepend-icon="mdi-home-account"
              size="small"
              :to="{ name: 'household', params: { id: h.household.id } }"
              variant="tonal"
            >Zum Haushalt</v-btn>
          </div>

          <div v-if="addressOf(h.household)" class="d-flex ga-2 mt-2">
            <v-icon color="medium-emphasis" icon="mdi-map-marker-outline" size="small" />
            <span>{{ addressOf(h.household) }}</span>
          </div>

          <div v-if="others(h).length > 0" class="d-flex flex-wrap ga-1 mt-2">
            <v-chip
              v-for="o in others(h)"
              :key="o.person.id"
              size="small"
              :to="{ name: 'member', params: { id: o.person.id } }"
              variant="tonal"
            >{{ o.person.first_name }} {{ o.person.last_name }} · {{ ROLE_LABELS[o.role] }}</v-chip>
          </div>
        </v-sheet>
      </div>

      <p v-else class="text-medium-emphasis">
        Noch keinem Haushalt zugeordnet.
        <router-link :to="{ name: 'households' }">Haushalte verwalten</router-link>
      </p>
    </v-card-text>
  </v-card>
</template>

<script lang="ts" setup>
  // The households of a person, read-only; they are edited on the Haushalte tab.
  import type { HouseholdRole, HouseholdWithMembers } from '@/types/db'
  import { ROLE_LABELS } from '@/utils/households'

  type Entry = { role: HouseholdRole, household: HouseholdWithMembers }

  const props = defineProps<{
    households: Entry[]
    /** may open the Haushalte tab (persons.read) */
    canOpen: boolean
    /** may manage households (persons.write): shows the link when there is none yet */
    canManage: boolean
    personId: string
  }>()

  /** the other persons of the household (persons hidden by access rules are left out) */
  function others (h: Entry) {
    return h.household.household_members.flatMap(m => m.person && m.person.id !== props.personId ? [{ role: m.role, person: m.person }] : [])
  }
  function addressOf (h: HouseholdWithMembers) {
    return [h.street, [h.zip, h.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  }
</script>
