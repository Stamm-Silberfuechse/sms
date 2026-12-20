<template>
  <FormDialog
    v-model="open"
    :max-width="480"
    readonly
    title="Tastenkürzel"
  >
    <v-list density="compact">
      <v-list-item
        v-for="s in SHORTCUTS"
        :key="s.keys"
        :title="s.label"
      >
        <template #append>
          <span v-for="(k, i) in s.keys.split(' ')" :key="i" class="ml-1">
            <kbd>{{ k }}</kbd>
          </span>
        </template>
      </v-list-item>
    </v-list>

    <p class="text-body-small text-medium-emphasis mt-2">Kürzel mit zwei Tasten tippst du nacheinander. In Eingabefeldern sind sie aus.</p>
  </FormDialog>
</template>

<script lang="ts" setup>
  import FormDialog from '@/components/FormDialog.vue'
  import { SHORTCUTS } from '@/utils/shortcuts'

  const open = defineModel<boolean>({ default: false })
</script>

<style scoped>
kbd {
  font-family: inherit;
  font-size: 0.8rem;
  padding: 1px 7px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 4px;
  background: rgba(var(--v-theme-on-surface), 0.04);
}
</style>
