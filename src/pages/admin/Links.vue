<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'home' }" title="Links">
      <v-btn
        color="primary"
        data-test="link-new"
        prepend-icon="mdi-plus"
        @click="edit(null)"
      >Neuer Link</v-btn>
    </PageTitle>

    <v-card variant="flat">
      <div class="pa-4">
        <SearchField v-model="query" data-test="link-search" placeholder="Links suchen" />
      </div>

      <p class="px-4 pb-2 text-body-medium text-medium-emphasis">Jeder Link ist für die gewählten Gruppen sichtbar (und ihre Untergruppen und Familien). Ohne Gruppe sieht ihn nur die Verwaltung.</p>

      <v-data-table
        data-test="link-table"
        density="comfortable"
        :headers="headers"
        :items="shown"
        :items-per-page="50"
        :loading="loading"
        loading-text="Lädt …"
        :no-data-text="query ? 'Keine Links passen zur Suche.' : 'Noch keine Links.'"
        :sort-by="[{ key: 'sort', order: 'asc' }]"
      >
        <template #[`item.url`]="{ item }">
          <a
            class="text-medium-emphasis"
            :href="item.url"
            rel="noopener noreferrer"
            target="_blank"
          >{{ item.url }}</a>
        </template>

        <template #[`item.groups`]="{ item }">
          <div class="d-flex flex-wrap ga-1 py-1">
            <GroupChip v-for="g in item.group_ids" :key="g" :group-id="g" />

            <v-chip
              v-if="item.group_ids.length === 0"
              color="warning"
              size="small"
              variant="tonal"
            >keine Gruppe: nur die Verwaltung</v-chip>
          </div>
        </template>

        <template #[`item.actions`]="{ item }">
          <div class="d-flex justify-end text-no-wrap">
            <v-btn
              aria-label="Nach oben"
              :disabled="item.index === 0 || !!query"
              icon="mdi-arrow-up"
              size="small"
              variant="text"
              @click="move(item.index, -1)"
            />

            <v-btn
              aria-label="Nach unten"
              :disabled="item.index === links.length - 1 || !!query"
              icon="mdi-arrow-down"
              size="small"
              variant="text"
              @click="move(item.index, 1)"
            />

            <v-btn
              aria-label="Link bearbeiten"
              icon="mdi-pencil-outline"
              size="small"
              variant="text"
              @click="edit(item)"
            />

            <v-btn
              aria-label="Link löschen"
              icon="mdi-delete-outline"
              size="small"
              variant="text"
              @click="remove(item)"
            />
          </div>
        </template>
      </v-data-table>
    </v-card>

    <FormDialog
      v-model="editing"
      :max-width="560"
      :on-submit="save"
      :title="draft.id ? 'Link bearbeiten' : 'Neuer Link'"
    >
      <div class="form-grid">
        <v-text-field
          v-model="draft.title"
          class="full"
          label="Titel"
          :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']"
        />

        <v-text-field
          v-model="draft.url"
          class="full"
          hint="muss mit https:// beginnen"
          label="Adresse"
          persistent-hint
          :rules="[(v: string) => /^https:\/\/\S+$/i.test(v?.trim() ?? '') || 'Eine Adresse mit https://']"
        />

        <GroupSelect
          v-model="draft.group_ids"
          class="full"
          closable-chips
          hint="Ohne Gruppe sieht nur die Verwaltung den Link."
          label="Sichtbar für Gruppen"
          persistent-hint
        />
      </div>
    </FormDialog>
  </v-container>
</template>

<script lang="ts" setup>
  // The links of the start page (#216): which outgoing links the administration offers to which groups. A page with a table instead of a dialog.
  import type { PortalLink } from '@/types/db'
  import { computed, onMounted, reactive, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import GroupChip from '@/components/groups/GroupChip.vue'
  import GroupSelect from '@/components/groups/GroupSelect.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import SearchField from '@/components/ui/SearchField.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { matchesQuery } from '@/utils/search'

  type Link = PortalLink & { sort: number, group_ids: string[] }

  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notify = useNotify()
  const links = ref<Link[]>([])
  const loading = ref(true)
  const query = ref('')
  const editing = ref(false)
  const draft = reactive<{ id: string | null, title: string, url: string, group_ids: string[] }>({ id: null, title: '', url: '', group_ids: [] })

  const headers = [
    { title: 'Titel', key: 'title', minWidth: '200px' },
    { title: 'Adresse', key: 'url' },
    { title: 'Gruppen', key: 'groups', sortable: false },
    { title: 'Reihenfolge', key: 'sort' },
    { title: '', key: 'actions', sortable: false, align: 'end' as const },
  ]

  // `index` is the place in the whole list (for moving up and down)
  const shown = computed(() => links.value
    .map((l, index) => ({ ...l, index }))
    .filter(l => matchesQuery(query.value, [l.title, l.url, ...l.group_ids.map(g => organization.groupById.get(g)?.name)])))

  async function load () {
    const { data, error } = await supabase.from('portal_links')
      .select('id, title, url, sort, portal_link_groups(group_id)')
      .eq('organization_id', session.org!.id)
      .order('sort')
      .order('title')
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    links.value = (data as unknown as Array<Omit<Link, 'group_ids'> & { portal_link_groups: Array<{ group_id: string }> }>)
      .map(({ portal_link_groups, ...l }) => ({ ...l, group_ids: portal_link_groups.map(g => g.group_id) }))
  }

  function edit (link: Link | null) {
    Object.assign(draft, link ? { id: link.id, title: link.title, url: link.url, group_ids: [...link.group_ids] } : { id: null, title: '', url: '', group_ids: [] })
    editing.value = true
  }

  async function save (): Promise<boolean> {
    const org = session.org!.id
    const row = { title: draft.title.trim(), url: draft.url.trim() }
    const res = draft.id
      ? await supabase.from('portal_links').update(row).eq('id', draft.id).select('id').single()
      : await supabase.from('portal_links').insert({ ...row, organization_id: org, sort: (links.value.at(-1)?.sort ?? 0) + 1 }).select('id').single()
    if (res.error) {
      notify.error(describeError(res.error))
      return false
    }
    const id = res.data.id as string
    const del = await supabase.from('portal_link_groups').delete().eq('link_id', id)
    const ins = draft.group_ids.length > 0
      ? await supabase.from('portal_link_groups').insert(draft.group_ids.map(group_id => ({ organization_id: org, link_id: id, group_id })))
      : { error: null }
    if (del.error || ins.error) {
      notify.error(describeError((del.error ?? ins.error)!))
      return false
    }
    notify.success('Gespeichert')
    await load()
    return true
  }

  async function move (index: number, by: -1 | 1) {
    const a = links.value[index]!
    const b = links.value[index + by]!
    // swap the positions (renumber when they are equal)
    const [sa, sb] = a.sort === b.sort ? [index + by, index] : [b.sort, a.sort]
    const results = await Promise.all([
      supabase.from('portal_links').update({ sort: sa }).eq('id', a.id),
      supabase.from('portal_links').update({ sort: sb }).eq('id', b.id),
    ])
    const error = results.find(r => r.error)?.error
    if (error) {
      notify.error(describeError(error))
    }
    await load()
  }

  async function remove (link: Link) {
    if (!(await confirm({ title: `Link „${link.title}“ löschen?`, action: 'Löschen' }))) {
      return
    }
    const { error } = await supabase.from('portal_links').delete().eq('id', link.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Gelöscht')
    await load()
  }

  onMounted(load)
</script>
