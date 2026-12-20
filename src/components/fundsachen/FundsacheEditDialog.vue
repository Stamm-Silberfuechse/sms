<template>
  <FormDialog
    v-model="open"
    :max-width="640"
    :on-submit="save"
    :submit-text="item ? 'Speichern' : 'Anlegen'"
    :title="item ? 'Fundsache bearbeiten' : 'Neue Fundsache'"
    @open="reset"
  >
    <template #activator="{ props: activator }">
      <slot name="activator" :props="activator" />
    </template>

    <div class="form-grid">
      <v-text-field
        v-model="draft.title"
        :autofocus="autofocus"
        class="full"
        label="Was wurde gefunden?"
        :rules="[required]"
      />

      <v-date-input v-model="draft.found_on" label="Gefunden am" :rules="[(v: unknown) => !!v || 'Bitte ein Datum wählen']" />
      <v-text-field v-model="draft.location" label="Wo?" prepend-inner-icon="mdi-map-marker-outline" />

      <v-autocomplete
        v-model="draft.events"
        chips
        class="full"
        closable-chips
        item-title="title"
        item-value="id"
        :items="recentEvents"
        label="Bei Termin"
        multiple
        no-data-text="Keine Termine in den letzten Monaten."
      />

      <v-textarea
        v-model="draft.description"
        auto-grow
        class="full"
        label="Beschreibung (Farbe, Größe, Name …)"
        rows="2"
      />

      <div class="full">
        <div class="form-section-title mb-2">Fotos</div>

        <div v-if="draft.media.length > 0" class="d-flex flex-wrap ga-2 mb-3">
          <div v-for="m in draft.media" :key="m.path" class="position-relative">
            <v-img
              class="rounded"
              cover
              height="96"
              :src="thumbs[m.thumbnail_path]"
              width="96"
            />

            <v-btn
              aria-label="Foto entfernen"
              class="position-absolute"
              color="surface"
              icon="mdi-close"
              size="x-small"
              style="top: 4px; right: 4px;"
              @click="removeMedia(m)"
            />
          </div>
        </div>

        <v-file-upload
          v-model="newFiles"
          clearable
          filter-by-type="image/*"
          multiple
          title="Fotos hierher ziehen oder aufnehmen"
        />
      </div>
    </div>
  </FormDialog>
</template>

<script lang="ts" setup>
  import type { Fundsache, FundsacheMedia } from '@/types/db'
  import { format, parseISO, subMonths } from 'date-fns'
  import { ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useDraft } from '@/composables/draft'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { autofocus } from '@/utils/device'
  import { resizeImage } from '@/utils/images'
  import { signedUrls } from '@/utils/storage'

  const props = defineProps<{ item?: Fundsache & { events: string[] } }>()
  const emit = defineEmits<{ saved: [] }>()

  const session = useSessionStore()
  const notify = useNotify()
  const open = ref(false)
  const newFiles = ref<File[]>([])
  const removed = ref<FundsacheMedia[]>([])
  const thumbs = ref<Record<string, string>>({})
  const recentEvents = ref<{ id: string, title: string }[]>([])

  interface Draft {
    title: string
    found_on: Date | null
    location: string
    description: string
    events: string[]
    media: FundsacheMedia[]
  }
  const { draft, reset: resetDraft } = useDraft(open, () => props.item, (i): Draft => i
    ? { title: i.title, found_on: parseISO(i.found_on), location: i.location, description: i.description, events: [...i.events], media: [...i.media] }
    : { title: '', found_on: new Date(), location: '', description: '', events: [], media: [] })

  const required = (v: string) => !!v?.trim() || 'Bitte ausfüllen'

  async function reset () {
    newFiles.value = []
    removed.value = []
    resetDraft()
    const [events, urls] = await Promise.all([
      supabase.from('events').select('id, title, starts_at').eq('organization_id', session.org!.id).gte('starts_at', subMonths(new Date(), 6).toISOString()).lte('starts_at', new Date().toISOString()).order('starts_at', { ascending: false }),
      signedUrls('fundsachen', draft.value.media.map(m => m.thumbnail_path)),
    ])
    recentEvents.value = (events.data ?? []).map(e => ({
      id: e.id as string, title: `${e.title} (${format(parseISO(e.starts_at as string), 'd.M.yyyy')})`,
    }))
    thumbs.value = urls
  }

  function removeMedia (m: FundsacheMedia) {
    draft.value.media = draft.value.media.filter(x => x.path !== m.path)
    removed.value.push(m)
  }

  async function save (): Promise<boolean> {
    try {
      const orgId = session.org!.id
      const d = draft.value
      const row = {
        title: d.title.trim(), found_on: format(d.found_on!, 'yyyy-MM-dd'), location: d.location ?? '', description: d.description ?? '',
      }
      const res = props.item
        ? await supabase.from('fundsachen').update(row).eq('id', props.item.id).select('id').single()
        : await supabase.from('fundsachen').insert({ ...row, organization_id: orgId }).select('id').single()
      if (res.error) {
        throw res.error
      }
      const id = res.data.id as string

      // each photo: a 1600px version and a 400px thumbnail, both JPEG
      const media = [...d.media]
      for (const file of newFiles.value) {
        const base = `${orgId}/${id}/${crypto.randomUUID()}`
        const [full, thumb] = await Promise.all([resizeImage(file, 1600), resizeImage(file, 400, 0.75)])
        for (const [path, blob] of [[`${base}.jpg`, full], [`${base}-thumb.jpg`, thumb]] as const) {
          const up = await supabase.storage.from('fundsachen').upload(path, blob, { contentType: 'image/jpeg' })
          if (up.error) {
            throw up.error
          }
        }
        media.push({ path: `${base}.jpg`, thumbnail_path: `${base}-thumb.jpg`, mime_type: 'image/jpeg' })
      }
      const upd = await supabase.from('fundsachen').update({ media }).eq('id', id)
      if (upd.error) {
        throw upd.error
      }
      if (removed.value.length > 0) {
        await supabase.storage.from('fundsachen').remove(removed.value.flatMap(m => [m.path, m.thumbnail_path]))
      }

      const del = await supabase.from('fundsache_events').delete().eq('fundsache_id', id)
      if (del.error) {
        throw del.error
      }
      if (d.events.length > 0) {
        const ins = await supabase.from('fundsache_events')
          .insert(d.events.map(event_id => ({ organization_id: orgId, fundsache_id: id, event_id })))
        if (ins.error) {
          throw ins.error
        }
      }
      notify.success(props.item ? 'Fundsache gespeichert' : `„${row.title}“ eingetragen`)
      emit('saved')
      return true
    } catch (error) {
      notify.error(describeError(error as { code?: string, message?: string }))
      return false
    }
  }
</script>
