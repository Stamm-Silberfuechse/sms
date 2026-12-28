<template>
  <v-container max-width="1400">
    <PageTitle title="Fundsachen">
      <FundsacheEditDialog v-if="canWrite" @saved="load">
        <template #activator="{ props }">
          <v-btn v-bind="props" color="primary" prepend-icon="mdi-tag-plus-outline">Eintragen</v-btn>
        </template>
      </FundsacheEditDialog>
    </PageTitle>

    <!-- search, filters and the list in one card, as in the Protokoll (#105) -->
    <v-card data-test="list-card" variant="flat">
      <div class="d-flex flex-wrap align-center ga-3 pa-4">
        <SearchField
          v-model="search"
        />

        <FilterChips
          v-model="filter"
          :items="[
            { title: 'Noch da', value: 'open' },
            { title: 'Abgeholt', value: 'claimed' },
            ...(canWrite ? [{ title: 'Archiv', value: 'archived' }] : []),
          ]"
          mandatory
        />
      </div>

      <v-progress-linear v-if="loading" color="primary" indeterminate />

      <EmptyState v-if="!loading && shown.length === 0" icon="mdi-tag-multiple-outline" :text="filter === 'open' ? 'Gerade liegt nichts herum.' : 'Nichts gefunden.'" />

      <!-- MasonryGrid places its cards absolutely across its full width, so the padding sits on a wrapper -->
      <div v-else class="px-4 pb-4">
        <MasonryGrid :max-columns="4" :min-column-width="280">
          <v-card
            v-for="item in shown"
            :key="item.id"
            border
            class="d-flex flex-column"
            variant="flat"
          >
            <v-card-item>
              <template #prepend>
                <v-badge color="primary" :content="item.media.length" :model-value="item.media.length > 1">
                  <v-avatar
                    v-if="item.media.length > 0"
                    :aria-label="`Fotos von ${item.title} ansehen`"
                    class="clickable"
                    color="surface-light"
                    data-test="fundsache-photo"
                    role="button"
                    rounded="lg"
                    size="64"
                    tabindex="0"
                    @click="showPhotos(item)"
                    @keydown.enter="showPhotos(item)"
                  >
                    <v-img cover :src="urls[item.media[0]!.thumbnail_path]" />
                  </v-avatar>

                  <v-avatar
                    v-else
                    color="surface-light"
                    rounded="lg"
                    size="64"
                  ><v-icon color="medium-emphasis" icon="mdi-tag-outline" size="36" /></v-avatar>
                </v-badge>
              </template>

              <v-card-title>{{ item.title }}</v-card-title>

              <v-card-subtitle>
                {{ formatDate(item.found_on) }}<span v-if="item.location"> · {{ item.location }}</span>
              </v-card-subtitle>
            </v-card-item>

            <v-card-text class="flex-grow-1 pb-2">
              <p v-if="item.description" class="mb-2">{{ item.description }}</p>

              <div class="d-flex flex-wrap ga-1">
                <v-chip
                  v-if="item.claimed"
                  color="success"
                  prepend-icon="mdi-check"
                  size="small"
                  variant="tonal"
                >Abgeholt</v-chip>

                <v-chip
                  v-if="item.owner_reported && !item.claimed"
                  color="info"
                  data-test="owner-reported"
                  prepend-icon="mdi-hand-back-right-outline"
                  size="small"
                  variant="tonal"
                >Besitzer*in gemeldet</v-chip>

                <v-chip
                  v-for="e in item.eventTitles"
                  :key="e"
                  prepend-icon="mdi-calendar-outline"
                  size="small"
                  variant="tonal"
                >{{ e }}</v-chip>
              </div>

              <!-- who reported: the person themselves and the leadership (the database shows nobody else the reports) -->
              <div v-if="reportsOf(item).length > 0" class="text-body-small text-medium-emphasis mt-2" data-test="claims">
                <v-icon icon="mdi-account-check-outline" size="small" />
                Gemeldet von {{ reportsOf(item).map(c => c.account_id === session.accountId ? 'dir' : c.name || 'unbekannt').join(', ') }}
              </div>
            </v-card-text>

            <v-card-actions v-if="canWrite || !item.claimed">
              <v-btn
                v-if="!item.claimed && !item.archived && !myReport(item)"
                data-test="claim"
                prepend-icon="mdi-hand-back-right-outline"
                variant="text"
                @click="report(item)"
              >Das gehört mir</v-btn>

              <v-btn
                v-else-if="!item.claimed && myReport(item)"
                data-test="unclaim"
                prepend-icon="mdi-undo"
                variant="text"
                @click="withdraw(myReport(item)!, item)"
              >Meldung zurücknehmen</v-btn>

              <v-spacer />

              <v-menu v-if="canWrite">
                <template #activator="{ props }">
                  <v-btn
                    aria-label="Mehr"
                    v-bind="props"
                    icon="mdi-dots-vertical"
                    size="small"
                    variant="text"
                  />
                </template>

                <v-list density="compact">
                  <v-list-item
                    :prepend-icon="item.claimed ? 'mdi-undo' : 'mdi-check'"
                    :title="item.claimed ? 'Doch nicht abgeholt' : 'Abgeholt'"
                    @click="setClaimed(item, !item.claimed)"
                  />

                  <FundsacheEditDialog :item="item" @saved="load">
                    <template #activator="{ props }">
                      <v-list-item v-bind="props" prepend-icon="mdi-pencil-outline" title="Bearbeiten" />
                    </template>
                  </FundsacheEditDialog>

                  <v-list-item
                    :prepend-icon="item.archived ? 'mdi-archive-arrow-up-outline' : 'mdi-archive-outline'"
                    :title="item.archived ? 'Aus dem Archiv holen' : 'Archivieren'"
                    @click="setArchived(item, !item.archived)"
                  />

                  <v-list-item prepend-icon="mdi-delete-outline" title="Löschen" @click="remove(item)" />
                </v-list>
              </v-menu>
            </v-card-actions>
          </v-card>
        </MasonryGrid>
      </div>
    </v-card>

    <PhotoLightbox
      v-model="gallery"
      v-model:index="photoIndex"
      :photos="lightPhotos"
      :urls="urls"
    />
  </v-container>
</template>

<script lang="ts" setup>
  import type { Fundsache, GalleryPhoto } from '@/types/db'
  import { computed, onMounted, ref } from 'vue'
  import FundsacheEditDialog from '@/components/fundsachen/FundsacheEditDialog.vue'
  import PhotoLightbox from '@/components/gallery/PhotoLightbox.vue'
  import MasonryGrid from '@/components/MasonryGrid.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import EmptyState from '@/components/ui/EmptyState.vue'
  import FilterChips from '@/components/ui/FilterChips.vue'
  import SearchField from '@/components/ui/SearchField.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { formatDate } from '@/utils/format'
  import { signedUrls } from '@/utils/storage'

  type Item = Fundsache & { events: string[], eventTitles: string[] }

  const session = useSessionStore()
  const notify = useNotify()
  const canWrite = computed(() => session.can('fundsachen.write'))

  const items = ref<Item[]>([])
  const urls = ref<Record<string, string>>({})
  const loading = ref(true)
  const search = ref('')
  const filter = ref<'open' | 'claimed' | 'archived'>('open')
  const gallery = ref(false)
  const photoIndex = ref(0)
  const lightPhotos = ref<GalleryPhoto[]>([])
  interface Claim { id: string, fundsache_id: string, account_id: string, name: string }
  const claims = ref<Claim[]>([])

  const shown = computed(() => {
    const q = search.value?.trim().toLowerCase() ?? ''
    return items.value.filter(i => {
      const state = filter.value === 'archived' ? i.archived : !i.archived && (filter.value === 'claimed' ? i.claimed : !i.claimed)
      const text = !q || [i.title, i.description, i.location, ...i.eventTitles].some(t => t.toLowerCase().includes(q))
      return state && text
    })
  })

  async function load () {
    const { data, error } = await supabase.from('fundsachen')
      .select('*, fundsache_events(event:events(id, title))')
      .eq('organization_id', session.org!.id)
      .order('found_on', { ascending: false })
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    items.value = (data as Array<Fundsache & { fundsache_events: { event: { id: string, title: string } | null }[] }>)
      .map(({ fundsache_events, ...f }) => {
        const events = fundsache_events.flatMap(fe => fe.event ? [fe.event] : [])
        return { ...f, events: events.map(e => e.id), eventTitles: events.map(e => e.title) }
      })
    urls.value = await signedUrls('fundsachen', items.value.flatMap(i => i.media.map(m => m.thumbnail_path)))
    const reports = await supabase.from('fundsache_claims').select('id, fundsache_id, account_id, name').eq('organization_id', session.org!.id)
    claims.value = (reports.data ?? []) as Claim[]
  }

  // what the database lets this login see: the own reports, for the leadership all of them
  const reportsOf = (item: Item) => claims.value.filter(c => c.fundsache_id === item.id)
  const myReport = (item: Item) => reportsOf(item).find(c => c.account_id === session.accountId)

  async function report (item: Item) {
    const { error } = await supabase.from('fundsache_claims').insert({ organization_id: session.org!.id, fundsache_id: item.id })
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Danke, wir haben deine Meldung notiert.')
    await load()
  }

  async function withdraw (claim: Claim, item: Item) {
    const { error } = await supabase.from('fundsache_claims').delete().eq('id', claim.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.info(`Meldung zu „${item.title}“ zurückgenommen`)
    await load()
  }

  async function showPhotos (item: Item) {
    urls.value = { ...urls.value, ...await signedUrls('fundsachen', item.media.map(m => m.path)) }
    lightPhotos.value = item.media.map(m => ({
      id: m.path, path: m.path, thumbnail_path: m.thumbnail_path, taken_at: null, caption: '', photographer_name: '',
    }) as unknown as GalleryPhoto)
    photoIndex.value = 0
    gallery.value = true
  }

  async function update (item: Item, change: Partial<Fundsache>, message: string) {
    const { error } = await supabase.from('fundsachen').update(change).eq('id', item.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    Object.assign(item, change)
    notify.success(message)
  }

  function setClaimed (item: Item, claimed: boolean) {
    return update(item, { claimed }, claimed ? `„${item.title}“ ist abgeholt` : `„${item.title}“ liegt wieder bereit`)
  }
  function setArchived (item: Item, archived: boolean) {
    return update(item, { archived }, archived ? `„${item.title}“ archiviert` : `„${item.title}“ aus dem Archiv geholt`)
  }

  async function remove (item: Item) {
    if (!(await confirm({ title: `Fundsache „${item.title}“ löschen`, text: 'Die Fotos werden ebenfalls gelöscht.' }))) {
      return
    }
    const { error } = await supabase.from('fundsachen').delete().eq('id', item.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    if (item.media.length > 0) {
      await supabase.storage.from('fundsachen').remove(item.media.flatMap(m => [m.path, m.thumbnail_path]))
    }
    items.value = items.value.filter(i => i.id !== item.id)
    notify.success('Fundsache gelöscht')
  }

  onMounted(load)
</script>
