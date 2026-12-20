<template>
  <v-dialog v-model="open" :fullscreen="smAndDown" max-width="900" scrollable>
    <template #activator="{ props: activator }">
      <slot name="activator" :props="activator" />
    </template>

    <v-card>
      <v-card-item title="Spalten">
        <v-card-subtitle>Links auswählen, rechts die Reihenfolge festlegen</v-card-subtitle>

        <template #append>
          <v-btn aria-label="Schließen" icon="mdi-close" variant="text" @click="open = false" />
        </template>
      </v-card-item>

      <v-card-text class="picker">
        <div class="pane">
          <SearchField
            v-model="search"
            block
            class="mb-2"
            placeholder="Spalte suchen"
          />

          <v-list class="scroll" density="compact">
            <template v-for="(cols, group) in grouped" :key="group">
              <v-list-subheader>{{ group }}</v-list-subheader>

              <v-list-item
                v-for="c in cols"
                :key="c.key"
                :title="c.label"
                @click="toggle(c.key)"
              >
                <template #prepend>
                  <v-checkbox-btn :model-value="model.includes(c.key)" readonly />
                </template>
              </v-list-item>
            </template>
          </v-list>
        </div>

        <div class="pane">
          <div class="text-title-small mb-2">Reihenfolge ({{ model.length }})</div>

          <v-list class="scroll selected" density="compact">
            <v-list-item
              v-for="(key, i) in model"
              :key="key"
              :subtitle="byKey.get(key)?.group"
              :title="byKey.get(key)?.label ?? key"
            >
              <template #append>
                <v-btn
                  :aria-label="`${byKey.get(key)?.label} nach oben`"
                  density="comfortable"
                  :disabled="i === 0"
                  icon="mdi-arrow-up"
                  size="small"
                  variant="text"
                  @click="move(i, -1)"
                />

                <v-btn
                  :aria-label="`${byKey.get(key)?.label} nach unten`"
                  density="comfortable"
                  :disabled="i === model.length - 1"
                  icon="mdi-arrow-down"
                  size="small"
                  variant="text"
                  @click="move(i, 1)"
                />

                <v-btn
                  :aria-label="`${byKey.get(key)?.label} entfernen`"
                  density="comfortable"
                  icon="mdi-close"
                  size="small"
                  variant="text"
                  @click="toggle(key)"
                />
              </template>
            </v-list-item>

            <v-list-item v-if="model.length === 0" class="text-medium-emphasis" title="Noch keine Spalte gewählt" />
          </v-list>
        </div>
      </v-card-text>

      <v-card-actions>
        <v-btn :disabled="model.length === 0" variant="text" @click="model = []">Alle entfernen</v-btn>
        <v-spacer />
        <v-btn color="primary" variant="flat" @click="open = false">Fertig</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
  import type { ColumnDef } from '@/utils/lists'
  import { computed, ref } from 'vue'
  import { useDisplay } from 'vuetify'
  // Which columns a list has and in which order.
  import SearchField from '@/components/ui/SearchField.vue'

  const props = defineProps<{ catalog: ColumnDef[] }>()
  const model = defineModel<string[]>({ required: true })
  const { smAndDown } = useDisplay()
  const open = ref(false)
  const search = ref('')

  const byKey = computed(() => new Map(props.catalog.map(c => [c.key, c])))
  const grouped = computed(() => {
    const q = search.value?.trim().toLowerCase() ?? ''
    const out: Record<string, ColumnDef[]> = {}
    for (const c of props.catalog) {
      if (!q || c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q)) {
        (out[c.group] ??= []).push(c)
      }
    }
    return out
  })

  function toggle (key: string) {
    model.value = model.value.includes(key) ? model.value.filter(k => k !== key) : [...model.value, key]
  }

  function move (i: number, by: number) {
    const list = [...model.value]
    const [item] = list.splice(i, 1)
    list.splice(i + by, 0, item!)
    model.value = list
  }
</script>

<style scoped>
.picker {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 16px;
}

.scroll {
  max-height: 55vh;
  overflow-y: auto;
}

.selected {
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
}

@media (max-width: 599px) {
  .picker {
    grid-template-columns: minmax(0, 1fr);
  }

  .scroll {
    max-height: none;
  }
}
</style>
