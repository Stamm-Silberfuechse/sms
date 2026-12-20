<template>
  <FormDialog
    v-model="open"
    max-width="760"
    readonly
    :subtitle="title"
    title="Änderungen"
    @open="load"
  >
    <template #activator="{ props: activator }">
      <slot name="activator" :props="activator" />
    </template>

    <div v-if="loading" class="d-flex justify-center py-6">
      <v-progress-circular color="primary" indeterminate />
    </div>

    <v-alert v-else-if="failed" type="error" variant="tonal">{{ failed }}</v-alert>

    <p v-else-if="entries.length === 0" class="text-medium-emphasis">Noch keine Änderungen aufgezeichnet.</p>

    <template v-else>
      <v-chip-group
        v-if="categories.length > 1"
        v-model="filter"
        class="mb-2"
        color="primary"
        mandatory
      >
        <v-chip filter value="all" variant="tonal">Alle</v-chip>

        <v-chip
          v-for="c in categories"
          :key="c"
          filter
          :value="c"
          variant="tonal"
        >{{ CATEGORY_LABELS[c] }}</v-chip>
      </v-chip-group>

      <template v-for="day in days" :key="day.day">
        <v-list-subheader class="px-0">{{ day.day }}</v-list-subheader>

        <div v-for="entry in day.entries" :key="entry.id" class="mb-4" data-test="audit-entry">
          <div class="text-body-medium">
            <span class="text-medium-emphasis">{{ time(entry.at) }}</span> · <strong>{{ entry.by_name }}</strong>
            <span v-if="entry.action !== 'update'" class="text-medium-emphasis"> · {{ entry.action === 'insert' ? 'angelegt' : 'gelöscht' }}</span>
          </div>

          <div
            v-for="[field, change] in visibleChanges(entry.changes)"
            :key="field"
            class="audit-row"
          >
            <span class="audit-row__label text-medium-emphasis">{{ fieldLabel(entry.source, field, context) }}</span>

            <span v-if="isSealedChange(change)" class="audit-row__values">
              {{ sealedText(change) }}
              <span class="text-medium-emphasis text-body-small">(verschlüsselt, der Wert wird nicht protokolliert)</span>
            </span>

            <span v-else-if="folded(entry, field, change)" class="audit-row__values">
              <v-btn size="small" variant="text" @click="toggle(entry.id, field)">
                Text geändert<v-icon end :icon="isOpen(entry.id, field) ? 'mdi-chevron-up' : 'mdi-chevron-down'" />
              </v-btn>

              <span v-if="isOpen(entry.id, field)" class="audit-row__long">
                <span class="text-error text-decoration-line-through">{{ plain(change.old) }}</span>
                <span class="text-success">{{ plain(change.new) }}</span>
              </span>
            </span>

            <span v-else class="audit-row__values">
              <template v-if="entry.action !== 'insert'">
                <span class="text-error text-decoration-line-through">{{ value(entry, field, change.old) }}</span>
                <v-icon v-if="entry.action === 'update'" class="mx-1" icon="mdi-arrow-right" size="small" />
              </template>

              <span v-if="entry.action !== 'delete'" class="text-success">{{ value(entry, field, change.new) }}</span>
            </span>
          </div>
        </div>
      </template>
    </template>
  </FormDialog>
</template>

<script lang="ts" setup>
  // The change history of a member, event, gallery or photo (audit_entries() decides what the viewer may see).
  //   <ChangeHistoryDialog subject-type="event" :subject-id="event.id" :title="event.title">
  //     <template #activator="{ props }"><v-btn v-bind="props" icon="mdi-history" /></template>
  //   </ChangeHistoryDialog>
  import { format, parseISO } from 'date-fns'
  import { computed, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import {
    type AuditCategory, type AuditChange, type AuditEntry, CATEGORY_LABELS, categoryOf, fieldLabel, formatValue, groupByDay, isLongText,
    isSealedChange, type LabelContext, sealedText, visibleChanges,
  } from '@/utils/audit'
  import { plainText } from '@/utils/format'

  const props = defineProps<{
    subjectType: 'person' | 'event' | 'photo' | 'gallery'
    subjectId: string
    title?: string
    /** ids -> names the page already knows (households, persons) */
    names?: Map<string, string>
  }>()

  const open = defineModel<boolean>({ default: false })
  const org = useOrganizationStore()
  const loading = ref(false)
  const failed = ref('')
  const entries = ref<AuditEntry[]>([])
  const filter = ref<AuditCategory | 'all'>('all')
  const expanded = ref(new Set<string>())

  const context = computed<LabelContext>(() => ({
    fields: org.fields,
    groups: org.groupById,
    calendars: new Map(org.calendars.map(c => [c.id, c])),
    names: props.names,
  }))

  const categories = computed(() => [...new Set(entries.value.map(e => categoryOf(e)))]
    .toSorted((a, b) => Object.keys(CATEGORY_LABELS).indexOf(a) - Object.keys(CATEGORY_LABELS).indexOf(b)))
  const days = computed(() => groupByDay(entries.value.filter(e => filter.value === 'all' || categoryOf(e) === filter.value)))

  async function load () {
    loading.value = true
    failed.value = ''
    filter.value = 'all'
    expanded.value = new Set()
    const { data, error } = await supabase.rpc('audit_entries', { subject_type: props.subjectType, subject_id: props.subjectId })
    loading.value = false
    if (error) {
      failed.value = describeError(error)
      return
    }
    entries.value = (data ?? []) as AuditEntry[]
  }

  const time = (at: string) => format(parseISO(at), 'HH:mm')
  const value = (entry: AuditEntry, field: string, v: unknown) => formatValue(entry.source, field, v, context.value)
  const plain = (v: unknown) => ([null, undefined, ''].includes(v as null) ? '–' : plainText(String(v)))

  /** long text and formatted text are folded; the rest is shown inline */
  function folded (entry: AuditEntry, field: string, change: AuditChange) {
    return [change.old, change.new].some(v => typeof v === 'string' && isLongText(v)) && field !== 'photo_path'
  }
  const key = (id: number, field: string) => `${id}:${field}`
  const isOpen = (id: number, field: string) => expanded.value.has(key(id, field))
  function toggle (id: number, field: string) {
    const next = new Set(expanded.value)
    if (!next.delete(key(id, field))) {
      next.add(key(id, field))
    }
    expanded.value = next
  }
</script>

<style scoped>
.audit-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-top: 4px;
  padding-left: 12px;
  border-left: 2px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.audit-row__label {
  flex: 0 0 150px;
}
.audit-row__values {
  flex: 1 1 200px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.audit-row__long {
  display: grid;
  gap: 4px;
  margin-top: 4px;
  white-space: pre-wrap;
}
</style>
