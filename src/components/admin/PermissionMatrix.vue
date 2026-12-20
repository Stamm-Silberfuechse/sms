<template>
  <div>
    <v-switch
      color="primary"
      :disabled="!grantable('all')"
      hide-details
      label="Alle Rechte"
      :model-value="all"
      @update:model-value="setAll(!!$event)"
    />

    <v-checkbox
      density="compact"
      :disabled="all || !grantable('org.admin')"
      hide-details
      label="Organisation einrichten (Einstellungen, Rollen, Kalender, Felder, Vorlagen)"
      :model-value="all || model.includes('org.admin')"
      @update:model-value="toggle('org.admin', !!$event)"
    />

    <v-table class="matrix mt-2" density="compact">
      <thead>
        <tr>
          <th>Bereich</th>
          <th class="text-center">Lesen</th>
          <th class="text-center">Bearbeiten</th>
          <th class="text-center">Mehr</th>
        </tr>
      </thead>

      <tbody>
        <tr v-for="area in AREAS" :key="area.key">
          <td>
            <div class="font-weight-medium">{{ area.label }}</div>
            <div class="text-body-small text-medium-emphasis">{{ area.hint }}</div>
          </td>

          <td class="text-center">
            <v-tooltip v-if="area.read === null" location="top" text="Sehen alle Mitglieder">
              <template #activator="{ props: tip }">
                <v-icon v-bind="tip" color="medium-emphasis" icon="mdi-account-group-outline" />
              </template>
            </v-tooltip>

            <v-checkbox-btn
              v-else
              :aria-label="`${area.label} lesen`"
              class="justify-center"
              :disabled="all || levelOf(area, model) === 'write' || !grantable(area.read)"
              :model-value="levelOf(area, model) !== 'none'"
              @update:model-value="set(area, $event ? 'read' : 'none')"
            />
          </td>

          <td class="text-center">
            <v-checkbox-btn
              :aria-label="`${area.label} bearbeiten`"
              class="justify-center"
              :disabled="all || !grantable(area.write)"
              :model-value="levelOf(area, model) === 'write'"
              @update:model-value="set(area, $event ? 'write' : 'read')"
            />
          </td>

          <td class="text-center">
            <v-checkbox-btn
              v-if="area.extra"
              :aria-label="area.extra.label"
              class="justify-center"
              :disabled="all || !grantable(area.extra.permission)"
              :label="area.extra.label"
              :model-value="all || model.includes(area.extra.permission)"
              @update:model-value="toggle(area.extra.permission, !!$event)"
            />
          </td>
        </tr>
      </tbody>
    </v-table>

    <v-alert
      v-if="all || levelOf(healthArea, model) !== 'none'"
      class="mt-2"
      data-test="health-warning"
      density="compact"
      icon="mdi-heart-pulse"
      type="warning"
      variant="tonal"
    >
      Diese Rolle sieht die Gesundheitsdaten und Notfallkontakte <strong>aller</strong> Mitglieder. Gruppenleitungen sehen die
      ihrer Gruppen ohnehin; für Fahrten und Lager lässt sich die Einsicht beim Termin befristet vergeben.
    </v-alert>

    <p class="text-body-small text-medium-emphasis mt-2">
      Bearbeiten schließt Lesen ein. Ohne Recht sieht jede:r, was die eigene Familie betrifft; Gruppenleitungen
      sehen und betreuen ihre Gruppen (Gesundheit, Anmeldungen, Auszeichnungen).
    </p>
  </div>
</template>

<script lang="ts" setup>
  // Edits a role's permissions as a table: one row per area, read/write (+ an extra column).
  import type { Permission } from '@/types/db'
  import type { Area, Level } from '@/utils/permissions'
  import { computed } from 'vue'
  import { AREAS, levelOf, withLevel } from '@/utils/permissions'

  const model = defineModel<string[]>({ required: true })
  // which rights the person editing may hand out (the database refuses everything else); without it everything is open
  const props = defineProps<{ can?: (permission: Permission) => boolean }>()
  const grantable = (permission: Permission | null) => permission === null || !props.can || props.can(permission)
  const all = computed(() => model.value.includes('all'))
  const healthArea = AREAS.find(a => a.key === 'health')!

  function set (area: Area, level: Level) {
    model.value = withLevel(area, model.value, level).toSorted()
  }

  function toggle (permission: string, on: boolean) {
    const rest = model.value.filter(p => p !== permission)
    model.value = (on ? [...rest, permission] : rest).toSorted()
  }

  function setAll (on: boolean) {
    toggle('all', on)
  }
</script>

<style scoped>
.matrix th,
.matrix td {
  padding-inline: 8px !important;
}

.matrix td:first-child {
  min-width: 140px;
}
</style>
