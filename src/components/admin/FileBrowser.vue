<template>
  <div>
    <v-row>
      <v-col cols="12" md="4">
        <v-card variant="flat">
          <v-treeview
            v-model:activated="activated"
            activatable
            color="primary"
            item-children="children"
            item-title="title"
            item-value="id"
            :items="tree"
            :load-children="loadChildren"
            return-object
            @update:activated="show"
          >
            <template #prepend="{ item }">
              <v-icon :icon="item.icon" />
            </template>

            <template #append="{ item }">
              <span class="text-body-small text-medium-emphasis">{{ item.note }}</span>
            </template>
          </v-treeview>
        </v-card>
      </v-col>

      <v-col cols="12" md="8">
        <v-card variant="flat">
          <v-card-item :subtitle="current ? `${rows.length} Dateien in diesem Ordner · ${current.path}` : 'Wähle links einen Ordner.'" :title="current?.title ?? 'Ordner wählen'">
            <template v-if="current" #append>
              <v-switch
                v-model="onlyOrphans"
                density="compact"
                hide-details
                label="Nur verwaiste"
              />

              <v-switch
                v-if="current.bucket === 'gallery' || current.bucket === 'avatars'"
                v-model="onlyMissing"
                class="ml-4"
                density="compact"
                hide-details
                label="Ohne Vorschaubild"
              />
            </template>
          </v-card-item>

          <v-progress-linear v-if="loadingFiles" color="primary" indeterminate />

          <v-list v-if="current" lines="two">
            <v-list-item v-for="f in visible" :key="f.name" class="media-row">
              <template #prepend>
                <v-avatar class="mr-3" rounded size="56" variant="tonal">
                  <v-img v-if="previews[f.name]" cover :src="previews[f.name]" />
                  <v-icon v-else :icon="f.image ? 'mdi-image-outline' : (f.video ? 'mdi-video-outline' : 'mdi-file-outline')" />
                </v-avatar>
              </template>

              <v-list-item-title class="text-wrap" style="word-break: break-all;">{{ f.name }}</v-list-item-title>

              <v-list-item-subtitle class="text-wrap">
                {{ formatSize(f.size) }} · {{ f.mime ?? 'unbekannter Typ' }}
                · hochgeladen {{ f.created_at ? format(parseISO(f.created_at), 'd.M.yyyy HH:mm', { locale: de }) : '–' }}
                <template v-if="f.uploader"> von {{ f.uploader }}</template>
              </v-list-item-subtitle>

              <div class="d-flex flex-wrap align-center ga-1 mt-1">
                <v-tooltip v-if="f.variants.length > 0" location="top">
                  <template #activator="{ props: marker }">
                    <v-chip
                      v-bind="marker"
                      :color="f.variants.some(v => v.size === null) ? 'error' : 'success'"
                      :prepend-icon="f.variants.some(v => v.size === null) ? 'mdi-image-off-outline' : 'mdi-image-check-outline'"
                      size="x-small"
                      variant="tonal"
                    >{{ f.variants.filter(v => v.size !== null).length }}/{{ f.variants.length }} Vorschau</v-chip>
                  </template>

                  <div v-for="v in f.variants" :key="v.label">{{ v.label }}: {{ v.size === null ? 'fehlt' : formatSize(v.size) }}</div>
                </v-tooltip>

                <v-chip
                  v-if="f.used_by"
                  prepend-icon="mdi-link-variant"
                  size="x-small"
                  :to="linkOf(f.used_by)"
                  variant="outlined"
                >{{ f.used_by.label }}</v-chip>

                <v-chip
                  v-else
                  color="warning"
                  prepend-icon="mdi-alert-outline"
                  size="x-small"
                  variant="tonal"
                >verwaist</v-chip>
              </div>
            </v-list-item>

            <v-list-item v-if="!loadingFiles && visible.length === 0" class="text-medium-emphasis" title="Keine Dateien." />
          </v-list>
        </v-card>
      </v-col>
    </v-row>
  </div>
</template>

<script lang="ts" setup>
  // Read-only view of every stored file: storage location, buckets and folders as a tree, files with their
  // smaller copies, upload time, uploader and what uses them (media.read; see public.media_list).
  import { format, parseISO } from 'date-fns'
  import { de } from 'date-fns/locale'
  import { computed, onMounted, ref } from 'vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { variantPath } from '@/utils/images'
  import { formatSize, signedUrls } from '@/utils/storage'

  interface Entry { kind: 'folder' | 'file', name: string, size: number, files: number, mime: string | null, created_at: string | null, uploader: string | null, used_by: Usage | null }
  interface Usage { type: 'person' | 'gallery' | 'event' | 'mail' | 'fundsache', id: string, label: string }
  interface Node { id: string, title: string, icon: string, note?: string, bucket: string, path: string, children?: Node[] }
  interface Row extends Entry { image: boolean, video?: boolean, variants: Array<{ label: string, size: number | null }> }

  const BUCKETS: Record<string, { name: string, icon: string, copies: Array<{ suffix: 'sm' | 'md' | 'thumb', label: string }> }> = {
    'gallery': { name: 'Fotos', icon: 'mdi-image-multiple-outline', copies: [{ suffix: 'thumb', label: '480 px' }, { suffix: 'md', label: '1024 px' }] },
    'avatars': { name: 'Profilbilder', icon: 'mdi-account-circle-outline', copies: [{ suffix: 'sm', label: '128 px' }] },
    'events': { name: 'Termin-Anhänge', icon: 'mdi-paperclip', copies: [] },
    'fundsachen': { name: 'Fundsachen', icon: 'mdi-tag-multiple-outline', copies: [] },
    'mail-attachments': { name: 'Mail-Anhänge', icon: 'mdi-email-outline', copies: [] },
  }
  // what the top folders of a bucket are named after
  const OWNERS: Record<string, { table: string, select: string, label: (r: Record<string, string>) => string }> = {
    'gallery': { table: 'galleries', select: 'id, title', label: r => r.title! },
    'avatars': { table: 'persons', select: 'id, first_name, last_name', label: r => `${r.first_name} ${r.last_name}` },
    'events': { table: 'events', select: 'id, title', label: r => r.title! },
    'fundsachen': { table: 'fundsachen', select: 'id, title', label: r => r.title! },
    'mail-attachments': { table: 'mails', select: 'id, subject', label: r => r.subject! },
  }

  const session = useSessionStore()
  const notify = useNotify()
  const orgId = computed(() => session.org!.id)
  const buckets = ref<Array<{ bucket: string, files: number, bytes: number, copies: number, copy_bytes: number, orphans: number }>>([])
  const tree = ref<Node[]>([])
  const activated = ref<Node[]>([])
  const current = ref<Node | null>(null)
  const rows = ref<Row[]>([])
  const previews = ref<Record<string, string>>({})
  const loadingFiles = ref(false)
  const onlyOrphans = ref(false)
  const onlyMissing = ref(false)

  const visible = computed(() => rows.value.filter(r => (!onlyOrphans.value || !r.used_by)
    && (!onlyMissing.value || r.variants.some(v => v.size === null))))

  async function list (bucket: string, path: string): Promise<Entry[]> {
    const { data, error } = await supabase.rpc('media_list', { org: orgId.value, bucket, prefix: path })
    if (error) {
      notify.error(describeError(error))
      return []
    }
    return (data as Entry[]).map(e => ({ ...e, size: Number(e.size) }))
  }

  /** folders named by an id get the name of what they belong to */
  async function titles (bucket: string, folders: Entry[]): Promise<Record<string, string>> {
    const owner = OWNERS[bucket]
    if (!owner || folders.length === 0) {
      return {}
    }
    const { data } = await supabase.from(owner.table).select(owner.select).in('id', folders.map(f => f.name))
    return Object.fromEntries(((data ?? []) as unknown as Array<Record<string, string>>).map(r => [r.id!, owner.label(r)]))
  }

  async function folderNodes (bucket: string, path: string): Promise<Node[]> {
    const folders = (await list(bucket, path)).filter(e => e.kind === 'folder')
    const names = path === '' ? await titles(bucket, folders) : {}
    return folders.map(f => ({
      id: `${bucket}/${path}${f.name}`, title: names[f.name] ?? (path === '' && OWNERS[bucket] ? `Gelöscht (${f.name.slice(0, 8)}…)` : f.name), icon: 'mdi-folder-outline',
      note: formatSize(f.size), bucket, path: `${path}${f.name}/`, children: [],
    }))
  }

  async function loadChildren (item: unknown) {
    const node = item as Node
    node.children = await folderNodes(node.bucket, node.path)
  }

  async function show (selected: Node[]) {
    const node = selected[0]
    current.value = node ?? null
    rows.value = []
    previews.value = {}
    if (!node) {
      return
    }
    loadingFiles.value = true
    const entries = (await list(node.bucket, node.path)).filter(e => e.kind === 'file')
    const names = new Set(entries.map(e => e.name))
    const copies = BUCKETS[node.bucket]?.copies ?? []
    // a copy belongs to the original of the same name: a photo (.jpg) or a video (its poster frames)
    const stems = new Set(entries.flatMap(e => /\.(?:jpg|mp4|mov|webm)$/i.test(e.name) ? [e.name.replace(/\.[^.]+$/, '')] : []))
    const isCopy = (n: string) => /-(?:sm|md|thumb)\.jpg$/i.test(n) && copies.length > 0 && stems.has(n.replace(/-(?:sm|md|thumb)\.jpg$/i, ''))
    rows.value = entries.filter(e => !isCopy(e.name)).map(e => ({
      ...e,
      image: /^image\//.test(e.mime ?? ''),
      video: /^video\//.test(e.mime ?? ''),
      variants: /\.(?:jpg|mp4|mov|webm)$/i.test(e.name) ? copies.map(c => ({ label: c.label, size: entries.find(x => x.name === variantPath(e.name, c.suffix))?.size ?? null })) : [],
    }))
    loadingFiles.value = false
    // a preview is the smallest copy there is (else the file itself when it is small)
    const full = (n: string) => `${node.path}${n}`.replace(/^/, `${orgId.value}/`)
    const wanted = rows.value.flatMap(r => {
      const small = copies.map(c => variantPath(r.name, c.suffix)).find(n => names.has(n))
      const pick = small ?? (r.image && r.size < 400_000 ? r.name : null)
      return pick ? [[r.name, full(pick)] as const] : []
    })
    const urls = await signedUrls(node.bucket, wanted.map(w => w[1]))
    previews.value = Object.fromEntries(wanted.flatMap(([name, path]) => urls[path] ? [[name, urls[path]]] : []))
  }

  function linkOf (u: Usage) {
    switch (u.type) {
      case 'person': { return { name: 'member', params: { id: u.id } } }
      case 'gallery': { return { name: 'gallery', params: { id: u.id } } }
      case 'event': { return { name: 'event', params: { id: u.id } } }
      case 'mail': { return { name: 'mail', params: { id: u.id } } }
      default: { return { name: 'fundsachen' } }
    }
  }

  onMounted(async () => {
    const totals = await supabase.rpc('media_buckets', { org: orgId.value })
    if (totals.error) {
      notify.error(describeError(totals.error))
      return
    }
    buckets.value = totals.data as typeof buckets.value
    tree.value = buckets.value.map(b => ({
      id: b.bucket, title: BUCKETS[b.bucket]?.name ?? b.bucket, icon: BUCKETS[b.bucket]?.icon ?? 'mdi-folder-outline',
      note: formatSize(Number(b.bytes) + Number(b.copy_bytes)), bucket: b.bucket, path: '', children: [],
    }))
  })
</script>
