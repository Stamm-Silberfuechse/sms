<template>
  <v-card v-if="event.report_html" v-bind="$attrs" variant="flat">
    <v-card-item>
      <v-card-title>Fahrtenbericht</v-card-title>
      <v-card-subtitle v-if="event.report_html">{{ byline }}</v-card-subtitle>

      <template #append>
        <v-chip
          v-if="event.report_public && event.report_html"
          class="mr-1"
          size="small"
          variant="tonal"
        >
          öffentlich
        </v-chip>

        <v-btn
          v-if="canWrite && event.report_html"
          icon="mdi-pencil-outline"
          title="Bericht bearbeiten"
          variant="text"
          @click="edit = true"
        />
      </template>
    </v-card-item>

    <v-card-text>
      <!-- eslint-disable-next-line vue/no-v-html -- cleaned by safeHtml (DOMPurify, editor tags only) -->
      <div class="report" v-html="safeHtml(event.report_html)" />
    </v-card-text>
  </v-card>

  <FormDialog
    v-model="edit"
    max-width="860"
    :on-submit="save"
    title="Fahrtenbericht"
    @open="reset"
  >
    <RichTextEditor v-model="draft.html" label="Bericht" />

    <div class="form-grid mt-4">
      <v-autocomplete
        v-if="!draft.free"
        v-model="draft.author"
        clearable
        item-title="name"
        item-value="id"
        :items="people"
        label="Geschrieben von"
      />

      <v-text-field v-else v-model="draft.name" label="Geschrieben von (Name)" />

      <v-switch
        v-model="draft.free"
        density="compact"
        hide-details
        label="Anderen Namen angeben"
      />
    </div>

    <v-switch
      v-model="draft.isPublic"
      density="compact"
      hint="Nur wenn die Galerie veröffentlicht ist. Keine Namen von Kindern ohne Fotoerlaubnis nennen."
      label="Auf der öffentlichen Fotoseite zeigen"
      persistent-hint
    />
  </FormDialog>
</template>

<script lang="ts" setup>
  // The report of an event ("Fahrtenbericht"): formatted text with author, written by event editors and the
  // leaders of the event's groups. A draft is kept in the browser while typing, so a reload loses nothing.
  // Without a report nothing is shown; the page offers "Fahrtenbericht schreiben" to writers (open()).
  import type { Event } from '@/types/db'
  import { format, parseISO } from 'date-fns'
  import { computed, reactive, ref, watch } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import RichTextEditor from '@/components/RichTextEditor.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { safeHtml } from '@/utils/html'

  const props = defineProps<{ event: Event & { groups: string[] }, canWrite: boolean }>()
  const emit = defineEmits<{ saved: [] }>()
  defineOptions({ inheritAttrs: false })

  const session = useSessionStore()
  const notify = useNotify()
  const edit = ref(false)
  const people = ref<Array<{ id: string, name: string }>>([])
  const draft = reactive({ html: '', author: null as string | null, name: '', free: false, isPublic: false })
  const draftKey = computed(() => `sms-report-draft-${props.event.id}`)

  const byline = computed(() => {
    const author = props.event.report_author_person_id
      ? people.value.find(p => p.id === props.event.report_author_person_id)?.name
      : props.event.report_author_name
    const when = props.event.report_updated_at ? `aktualisiert ${format(parseISO(props.event.report_updated_at), 'dd.MM.yyyy')}` : ''
    return [author ? `von ${author}` : '', when].filter(Boolean).join(' · ')
  })

  function stored (): typeof draft | null {
    try {
      const raw = localStorage.getItem(draftKey.value)
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  }

  async function reset () {
    draft.html = props.event.report_html ?? ''
    draft.author = props.event.report_author_person_id ?? (props.event.report_html ? null : session.selfPerson?.id ?? null)
    draft.name = props.event.report_author_name ?? ''
    draft.free = !draft.author && !!draft.name
    draft.isPublic = props.event.report_public ?? false
    loadPeople()
    const saved = stored()
    if (saved && saved.html !== draft.html && await confirm({ title: 'Entwurf wiederherstellen?', text: 'Auf diesem Gerät liegt ein nicht gespeicherter Entwurf.', action: 'Wiederherstellen' })) {
      Object.assign(draft, saved)
    }
  }

  async function loadPeople () {
    if (people.value.length > 0) {
      return
    }
    const { data } = await supabase.from('persons').select('id, first_name, last_name').eq('organization_id', props.event.organization_id).order('last_name').limit(1000)
    people.value = (data ?? []).map(p => ({ id: p.id, name: `${p.first_name} ${p.last_name}` }))
  }

  // the author's name in the byline needs the list, too
  watch(() => props.event.report_author_person_id, id => {
    if (id) {
      loadPeople()
    }
  }, { immediate: true })

  let timer: ReturnType<typeof setTimeout> | undefined
  watch(draft, () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      try {
        if (edit.value) {
          localStorage.setItem(draftKey.value, JSON.stringify(draft))
        }
      } catch {
        // no storage: the draft just isn't kept
      }
    }, 1000)
  }, { deep: true })

  defineExpose({ open: () => {
    edit.value = true
  } })

  async function save () {
    const { error } = await supabase.rpc('save_event_report', {
      event: props.event.id,
      html: draft.html,
      author_person: draft.free ? null : draft.author,
      author_name: draft.free ? draft.name : '',
      is_public: draft.isPublic,
    })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    clearTimeout(timer)
    try {
      localStorage.removeItem(draftKey.value)
    } catch {
      // nothing stored
    }
    notify.success('Bericht gespeichert')
    emit('saved')
    return true
  }
</script>

<style scoped>
.report :deep(p) { margin: 0 0 16px; }
.report :deep(h2) { font-size: 20px; line-height: 1.3; margin: 24px 0 12px; }
.report :deep(h3) { font-size: 17px; line-height: 1.3; margin: 20px 0 8px; }
.report :deep(ul), .report :deep(ol) { margin: 0 0 16px; padding-left: 24px; }
.report :deep(blockquote) { margin: 0 0 16px; padding-left: 12px; border-left: 3px solid rgba(var(--v-border-color), var(--v-border-opacity)); }
</style>
