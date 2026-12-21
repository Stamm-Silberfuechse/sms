<template>
  <div data-test="file-tags">
    <v-card-text class="pb-0 text-medium-emphasis">
      Mit diesen Tags ordnest du die Dateien, die am Mitglied hochgeladen werden (z. B. Foto-Einverständniserklärung). Führungszeugnisse werden nicht als Datei abgelegt: am Mitglied wird nur die Einsichtnahme eingetragen.
      Ein Tag, zu dem es noch Dateien gibt, lässt sich nicht löschen. Mit einer Löschfrist werden die Dateien ehemaliger Mitglieder so
      viele Monate nach dem Austritt gelöscht; ohne Frist bleiben sie, bis die Person selbst gelöscht wird (Verwaltung → Datenschutz).
    </v-card-text>

    <v-list>
      <v-list-item
        v-for="t in tags"
        :key="t.id"
        :data-test="`tag-${t.name}`"
        :subtitle="t.retention_months === null ? 'ohne eigene Löschfrist' : `löschen ${t.retention_months} Monate nach dem Austritt`"
        :title="t.name"
      >
        <template #prepend><v-icon class="mr-2" color="primary" icon="mdi-tag-outline" /></template>

        <template #append>
          <v-btn
            aria-label="Nach oben"
            :disabled="tags.indexOf(t) === 0"
            icon="mdi-arrow-up"
            size="small"
            variant="text"
            @click="move(t, -1)"
          />

          <v-btn
            aria-label="Nach unten"
            :disabled="tags.indexOf(t) === tags.length - 1"
            icon="mdi-arrow-down"
            size="small"
            variant="text"
            @click="move(t, 1)"
          />

          <v-btn
            aria-label="Bearbeiten"
            color="primary"
            icon="mdi-pencil-outline"
            size="small"
            variant="text"
            @click="edit(t)"
          />

          <v-btn
            aria-label="Löschen"
            icon="mdi-delete-outline"
            size="small"
            variant="text"
            @click="remove(t)"
          />
        </template>
      </v-list-item>
    </v-list>

    <v-card-actions>
      <v-btn
        data-test="tag-add"
        prepend-icon="mdi-plus"
        variant="text"
        @click="edit(null)"
      >Tag</v-btn>
    </v-card-actions>

    <FormDialog
      v-model="editing"
      :max-width="420"
      :on-submit="save"
      :title="draft.id ? 'Tag bearbeiten' : 'Neuer Tag'"
    >
      <v-text-field
        v-model="draft.name"
        autofocus
        data-test="tag-name"
        label="Name"
        :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']"
      />

      <v-text-field
        v-model="draft.retention"
        data-test="tag-retention"
        hint="Leer: keine eigene Frist"
        label="Löschfrist nach dem Austritt (Monate)"
        min="0"
        persistent-hint
        :rules="[(v: string) => v === '' || (/^\d+$/.test(v) && Number(v) <= 240) || 'Ganze Monate, 0 bis 240']"
        type="number"
      />
    </FormDialog>
  </div>
</template>

<script lang="ts" setup>
  // Verwaltung → Organisation → Dokument-Tags: the tags for the files of members (#141).
  import { onMounted, reactive, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'

  interface Tag { id: string, name: string, position: number, retention_months: number | null }

  const session = useSessionStore()
  const notify = useNotify()
  const tags = ref<Tag[]>([])
  const editing = ref(false)
  const draft = reactive({ id: '', name: '', retention: '' })

  async function load () {
    const { data, error } = await supabase.from('file_tags').select('id, name, position, retention_months').eq('organization_id', session.org!.id).order('position').order('name')
    if (error) {
      notify.error(describeError(error))
      return
    }
    tags.value = (data ?? []) as Tag[]
  }

  function edit (t: Tag | null) {
    draft.id = t?.id ?? ''
    draft.name = t?.name ?? ''
    draft.retention = t?.retention_months === null || t?.retention_months === undefined ? '' : String(t.retention_months)
    editing.value = true
  }

  async function save (): Promise<boolean> {
    const name = draft.name.trim()
    const retention_months = String(draft.retention).trim() === '' ? null : Number(draft.retention)
    const { error } = draft.id
      ? await supabase.from('file_tags').update({ name, retention_months }).eq('id', draft.id)
      : await supabase.from('file_tags').insert({ organization_id: session.org!.id, name, retention_months, position: tags.value.length + 1 })
    if (error) {
      notify.error(error.code === '23505' ? 'Diesen Tag gibt es schon.' : describeError(error))
      return false
    }
    notify.success('Gespeichert')
    await load()
    return true
  }

  async function move (t: Tag, by: -1 | 1) {
    const i = tags.value.indexOf(t)
    const other = tags.value[i + by]
    if (!other) {
      return
    }
    const order = tags.value.map((x, n) => ({ id: x.id, position: n + 1 }))
    ;[order[i]!.position, order[i + by]!.position] = [order[i + by]!.position, order[i]!.position]
    const results = await Promise.all(order.map(o => supabase.from('file_tags').update({ position: o.position }).eq('id', o.id)))
    const failed = results.find(r => r.error)
    if (failed?.error) {
      notify.error(describeError(failed.error))
    }
    await load()
  }

  async function remove (t: Tag) {
    if (!await confirm({ title: `Tag „${t.name}“ löschen?`, text: 'Das geht nur, wenn keine Datei mehr diesen Tag hat.', action: 'Löschen' })) {
      return
    }
    const { error } = await supabase.from('file_tags').delete().eq('id', t.id)
    if (error) {
      notify.error(error.code === '23503' ? 'Zu diesem Tag gibt es noch Dateien. Lösche oder tausche sie zuerst.' : describeError(error))
      return
    }
    notify.success('Gelöscht')
    await load()
  }

  onMounted(load)
</script>
