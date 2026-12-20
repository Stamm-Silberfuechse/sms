<template>
  <FormDialog
    v-model="open"
    :max-width="640"
    :on-submit="save"
    submit-text="Speichern"
    :title="announcement ? 'Ankündigung bearbeiten' : 'Neue Ankündigung'"
    @open="reset"
  >
    <template #activator="{ props: activator }">
      <slot name="activator" :props="activator" />
    </template>

    <div class="form-grid">
      <v-text-field
        v-model="draft.title"
        class="full"
        :counter="200"
        label="Titel"
        :rules="[required]"
      />

      <RichTextEditor v-model="draft.body_html" class="full" label="Text" />

      <div class="full">
        <div class="form-section-title mb-1">Knöpfe mit Link</div>
        <div class="text-medium-emphasis text-body-small mb-2">Adresse: https://… für fremde Seiten oder ein Pfad wie /termine/… in der App. Höchstens {{ MAX_LINKS }}.</div>

        <div
          v-for="(_link, i) in draft.links"
          :key="i"
          class="d-flex ga-2 align-start"
        >
          <v-text-field
            v-model="draft.links[i]!.label"
            density="compact"
            label="Beschriftung"
            :rules="[linkRule]"
          />

          <v-text-field
            v-model="draft.links[i]!.url"
            density="compact"
            label="Adresse"
            :rules="[urlRule]"
          />

          <v-btn
            aria-label="Link entfernen"
            icon="mdi-close"
            size="small"
            variant="text"
            @click="draft.links.splice(i, 1)"
          />
        </div>

        <v-btn
          v-if="draft.links.length < MAX_LINKS"
          prepend-icon="mdi-plus"
          size="small"
          variant="text"
          @click="draft.links.push({ label: '', url: '' })"
        >
          Link hinzufügen
        </v-btn>
      </div>

      <GroupSelect
        v-model="draft.groups"
        class="full"
        closable-chips
        hint="Leer = alle Mitglieder. Gruppen schließen ihre Untergruppen, Familien und Leitungen ein."
        label="Für Gruppen"
        persistent-hint
      />

      <v-date-input v-model="draft.from" label="Sichtbar ab" :rules="[requiredDate]" />

      <v-date-input
        v-model="draft.until"
        clearable
        hint="Der Tag ist noch sichtbar. Leer = bleibt, bis du sie löschst."
        label="Sichtbar bis"
        persistent-hint
      />

      <v-switch
        v-if="!announcement?.pushed_at"
        v-model="draft.push"
        class="full"
        data-test="announcement-push"
        :disabled="startsLater"
        :hint="startsLater ? 'Ein Push geht nur, wenn die Ankündigung schon sichtbar ist.' : 'Nur Push, keine E-Mail: an die Mitglieder der gewählten Gruppen, ihre Familien und Leitungen (ohne Gruppen: alle).'"
        label="Push-Benachrichtigung senden"
        persistent-hint
      />
    </div>
  </FormDialog>
</template>

<script lang="ts" setup>
  // Create or edit an announcement (`announcement`), optionally prefilled (`initial`, e.g. from an event). Opened with v-model or an activator.
  import type { Announcement } from '@/types/db'
  import type { AnnouncementPrefill } from '@/utils/announcements'
  import { parseISO } from 'date-fns'
  import { computed, watch } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import GroupSelect from '@/components/groups/GroupSelect.vue'
  import RichTextEditor from '@/components/RichTextEditor.vue'
  import { announcementsChanged } from '@/composables/announcement'
  import { useDraft } from '@/composables/draft'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { defaultUntil, MAX_LINKS, validLink, validUrl } from '@/utils/announcements'
  import { api } from '@/utils/api'
  import { dayAfterIso, startOfDayIso } from '@/utils/events'

  const props = defineProps<{
    announcement?: Announcement
    initial?: AnnouncementPrefill | null
  }>()
  const emit = defineEmits<{ saved: [] }>()

  const open = defineModel<boolean>({ default: false })
  const session = useSessionStore()
  const notify = useNotify()

  interface Draft {
    title: string
    body_html: string
    links: Array<{ label: string, url: string }>
    groups: string[]
    from: Date | null
    until: Date | null
    event_id: string | null
    push: boolean
  }

  function build (a: Announcement | undefined): Draft {
    if (a) {
      // the stored end is the start of the day after the last visible day
      const until = a.visible_until ? new Date(parseISO(a.visible_until).getTime() - 1) : null
      return {
        title: a.title, body_html: a.body_html, links: a.links.map(l => ({ ...l })), groups: (a.announcement_groups ?? []).map(g => g.group_id),
        from: parseISO(a.visible_from), until, event_id: a.event_id, push: false,
      }
    }
    const i = props.initial
    return {
      title: i?.title ?? '', body_html: i?.body_html ?? '', links: i?.links.map(l => ({ ...l })) ?? [], groups: i?.groups ?? [],
      from: new Date(), until: i?.until ?? defaultUntil(), event_id: i?.event_id ?? null, push: false,
    }
  }
  const { draft, reset } = useDraft(open, () => props.announcement, build)

  // a push goes out when the announcement is saved, so it must be visible by then
  const startsLater = computed(() => !!draft.value.from && startOfDayIso(draft.value.from) > new Date().toISOString())
  watch(startsLater, later => {
    if (later) {
      draft.value.push = false
    }
  })

  const required = (v: string) => !!v?.trim() || 'Bitte ausfüllen'
  const requiredDate = (v: Date | null) => !!v || 'Bitte ein Datum wählen'
  const linkRule = (v: string) => (!!v?.trim() && v.trim().length <= 60) || '1 bis 60 Zeichen'
  const urlRule = (v: string) => validUrl(v ?? '') || 'Mit https:// oder als Pfad wie /termine/…'

  async function save (): Promise<boolean> {
    const d = draft.value
    const links = d.links.map(l => ({ label: l.label.trim(), url: l.url.trim() }))
    if (!links.every(l => validLink(l))) {
      notify.error('Bitte die Links prüfen.')
      return false
    }
    try {
      const orgId = session.org!.id
      const row = {
        title: d.title.trim(), body_html: d.body_html, links, event_id: d.event_id,
        visible_from: startOfDayIso(d.from ?? new Date()), visible_until: d.until ? dayAfterIso(d.until) : null,
      }
      let id = props.announcement?.id
      if (id) {
        const res = await supabase.from('announcements').update(row).eq('id', id)
        if (res.error) {
          throw res.error
        }
      } else {
        const res = await supabase.from('announcements').insert({ ...row, organization_id: orgId }).select('id').single()
        if (res.error) {
          throw res.error
        }
        id = res.data.id as string
      }
      const del = await supabase.from('announcement_groups').delete().eq('announcement_id', id)
      if (del.error) {
        throw del.error
      }
      if (d.groups.length > 0) {
        const ins = await supabase.from('announcement_groups').insert(d.groups.map(group_id => ({ organization_id: orgId, announcement_id: id, group_id })))
        if (ins.error) {
          throw ins.error
        }
      }
      notify.success(props.announcement ? 'Ankündigung gespeichert' : 'Ankündigung veröffentlicht')
      if (d.push) {
        try {
          const res = await api<{ sent: number }>(`/announcements/${id}/push?org=${orgId}`, { method: 'POST' })
          notify.success(res.sent === 1 ? 'Push an 1 Gerät gesendet' : `Push an ${res.sent} Geräte gesendet`)
        } catch (error) {
          notify.error(`Der Push wurde nicht gesendet: ${(error as Error).message}`)
        }
      }
      announcementsChanged.value++
      emit('saved')
      return true
    } catch (error) {
      notify.error(describeError(error as { code?: string, message?: string }))
      return false
    }
  }
</script>
