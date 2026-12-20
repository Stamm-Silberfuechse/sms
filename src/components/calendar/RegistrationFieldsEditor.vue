<template>
  <div class="d-flex flex-column ga-3">
    <v-sheet
      v-for="(f, i) in model"
      :key="i"
      border
      class="pa-3"
      rounded
    >
      <div class="form-grid">
        <v-text-field v-model="f.label" density="compact" label="Frage" :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']" />
        <v-select v-model="f.type" density="compact" :items="TYPES" label="Art" />

        <v-combobox
          v-if="f.type === 'select'"
          v-model="f.options"
          chips
          class="full"
          closable-chips
          density="compact"
          hint="Eingeben und mit Enter bestätigen"
          label="Auswahlmöglichkeiten"
          multiple
          :rules="[(v: string[]) => v?.length > 0 || 'Mindestens eine Möglichkeit']"
        />

        <div class="full d-flex align-center">
          <v-switch v-model="f.required" density="compact" hide-details :label="f.type === 'boolean' ? 'Muss angehakt werden' : 'Pflichtfeld'" />
          <v-spacer />

          <v-btn
            aria-label="Nach oben"
            :disabled="i === 0"
            icon="mdi-arrow-up"
            size="small"
            variant="text"
            @click="move(i, -1)"
          />

          <v-btn
            aria-label="Frage entfernen"
            icon="mdi-delete-outline"
            size="small"
            variant="text"
            @click="model.splice(i, 1)"
          />
        </div>
      </div>
    </v-sheet>

    <div>
      <v-btn prepend-icon="mdi-plus" variant="tonal" @click="add">Eigene Frage</v-btn>
    </div>
  </div>
</template>

<script lang="ts" setup>
  import type { RegistrationField } from '@/types/db'

  const model = defineModel<RegistrationField[]>({ required: true })

  const TYPES = [
    { value: 'text', title: 'Text' },
    { value: 'textarea', title: 'Längerer Text' },
    { value: 'select', title: 'Auswahl' },
    { value: 'boolean', title: 'Ja/Nein (Haken)' },
    { value: 'number', title: 'Zahl' },
    { value: 'date', title: 'Datum' },
  ]

  function add () {
    model.value.push({ key: '', label: '', type: 'text', options: [], required: false })
  }

  function move (i: number, by: number) {
    const [f] = model.value.splice(i, 1)
    model.value.splice(i + by, 0, f!)
  }
</script>
