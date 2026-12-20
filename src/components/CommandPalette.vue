<template>
  <v-dialog
    v-model="open"
    :fullscreen="xs"
    :max-width="620"
    :scrim="true"
    scrollable
    :transition="xs ? 'dialog-bottom-transition' : undefined"
    @after-leave="restoreFocus"
  >
    <v-card class="palette" :rounded="xs ? 0 : 'lg'">
      <div class="d-flex align-center pa-3 ga-2">
        <v-text-field
          ref="field"
          v-model="query"
          :aria-activedescendant="activeId"
          aria-controls="palette-results"
          aria-expanded="true"
          autofocus
          clearable
          density="comfortable"
          flat
          hide-details
          placeholder="Suchen: Mitglieder, Termine, Gruppen, Seiten"
          prepend-inner-icon="mdi-magnify"
          role="combobox"
          variant="solo-filled"
          @keydown.down.prevent="move(1)"
          @keydown.enter.prevent="choose(flat[active])"
          @keydown.up.prevent="move(-1)"
        />

        <v-btn
          v-if="xs"
          aria-label="Schließen"
          icon="mdi-close"
          variant="text"
          @click="open = false"
        />
      </div>

      <v-divider />

      <v-card-text id="palette-results" class="pa-0" role="listbox">
        <div v-if="flat.length === 0" class="pa-6 text-center text-medium-emphasis">
          {{ loading ? 'Lade …' : 'Nichts gefunden.' }}
        </div>

        <template v-for="section in sections" :key="section.title">
          <div class="section-title px-4 pt-3 pb-1 text-label-medium text-medium-emphasis">{{ section.title }}</div>

          <v-list class="py-0" density="compact">
            <v-list-item
              v-for="r in section.items"
              :id="`palette-${r.key}`"
              :key="r.key"
              :active="flat[active]?.key === r.key"
              color="primary"
              :prepend-icon="r.icon"
              role="option"
              :subtitle="r.subtitle"
              :title="r.title"
              @click="choose(r)"
              @mousemove="active = flat.indexOf(r)"
            >
              <template v-if="r.hint" #append>
                <kbd class="hint">{{ r.hint }}</kbd>
              </template>
            </v-list-item>
          </v-list>
        </template>
      </v-card-text>

      <v-divider v-if="!xs" />

      <div v-if="!xs" class="d-flex flex-wrap ga-4 px-4 py-2 text-body-small text-medium-emphasis">
        <span><kbd>↑</kbd> <kbd>↓</kbd> wählen</span>
        <span><kbd>Enter</kbd> öffnen</span>
        <span><kbd>Esc</kbd> schließen</span>
        <v-spacer />
        <span><kbd>?</kbd> alle Tastenkürzel</span>
      </div>

      <div aria-live="polite" class="sr-only">{{ flat.length }} Treffer</div>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
  // Search and navigation in one dialog (like the Vuetify docs): pages, members, events, groups and actions, grouped, with the
  // keyboard (↑ ↓ Enter Esc). Members and events are read once when the dialog opens; the database decides what the login sees,
  // and no health or bank data is involved.
  import { computed, nextTick, ref, watch } from 'vue'
  import { useRouter } from 'vue-router'
  import { useDisplay } from 'vuetify'
  import { logout } from '@/plugins/auth'
  import { supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { adminPages, mainPages } from '@/utils/navigation'
  import { matchScore } from '@/utils/search'
  import { shortcutFor } from '@/utils/shortcuts'

  interface Result {
    key: string
    kind: 'page' | 'person' | 'event' | 'group' | 'action'
    title: string
    subtitle?: string
    icon: string
    to?: object
    run?: () => void
    /** extra words that also find it (Fahrtenname, groups) */
    extra?: string[]
    hint?: string
  }

  const open = defineModel<boolean>({ default: false })
  const router = useRouter()
  const session = useSessionStore()
  const organization = useOrganizationStore()
  const { xs } = useDisplay()

  const query = ref('')
  const active = ref(0)
  const loading = ref(false)
  const field = ref<{ focus: () => void }>()
  const people = ref<Result[]>([])
  const events = ref<Result[]>([])
  let loadedFor = ''
  let previous: HTMLElement | null = null

  const RECENT_KEY = 'sms.recentSearch'
  const KINDS: Record<Result['kind'], string> = { page: 'Seiten', person: 'Mitglieder', event: 'Termine', group: 'Gruppen', action: 'Aktionen' }

  function readRecent (): Result[] {
    try {
      return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as Result[]
    } catch {
      return []
    }
  }
  function remember (r: Result) {
    if (r.run) {
      return
    }
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify([r, ...readRecent().filter(x => x.key !== r.key)].slice(0, 5)))
    } catch { /* private mode: no history */ }
  }

  const pages = computed<Result[]>(() => [
    ...mainPages(session).map(p => ({ key: `page-${p.to.name}`, kind: 'page' as const, title: p.title, icon: p.icon, to: p.to, hint: shortcutFor(p.to.name) })),
    { key: 'page-changelog', kind: 'page' as const, title: 'Änderungen', icon: 'mdi-text-box-outline', to: { name: 'changelog' } },
    ...adminPages(session).map(p => ({ key: `admin-${p.to.name}`, kind: 'page' as const, title: p.title, subtitle: 'Verwaltung', icon: p.icon, to: p.to })),
    ...(session.can('org.admin') || adminPages(session).length > 0 ? [{ key: 'page-admin', kind: 'page' as const, title: 'Verwaltung', icon: 'mdi-shield-outline', to: { name: 'admin' }, hint: shortcutFor('admin') }] : []),
  ])
  const actions = computed<Result[]>(() => [
    { key: 'action-notifications', kind: 'action', title: 'Benachrichtigungen', icon: 'mdi-bell-outline', to: { name: 'notifications' } },
    { key: 'action-account', kind: 'action', title: 'Mein Konto', icon: 'mdi-account-circle-outline', to: { name: 'account' }, hint: shortcutFor('account') },
    { key: 'action-settings', kind: 'action', title: 'Einstellungen', icon: 'mdi-cog-outline', to: { name: 'settings' }, hint: shortcutFor('settings') },
    { key: 'action-logout', kind: 'action', title: 'Abmelden', icon: 'mdi-logout', run: () => logout() },
  ])
  const groups = computed<Result[]>(() => organization.flatGroups.map(g => ({
    key: `group-${g.id}`, kind: 'group' as const, title: g.name, subtitle: organization.kindByKey.get(g.kind ?? '')?.name, icon: 'mdi-account-group-outline', to: { name: 'groups', query: { gruppe: g.id } },
  })))

  const everything = computed(() => [...pages.value, ...actions.value, ...people.value, ...events.value, ...groups.value])

  const results = computed<Result[]>(() => {
    const q = query.value?.trim() ?? ''
    if (!q) {
      const recent = readRecent().filter(r => !r.run)
      return [...recent, ...pages.value.filter(p => p.kind === 'page' && !recent.some(r => r.key === p.key))]
    }
    const rank: Record<Result['kind'], number> = { page: 3, action: 3, group: 2, person: 1, event: 1 }
    return everything.value
      .map(r => ({ r, s: matchScore(q, [r.title, r.subtitle, ...(r.extra ?? [])]) }))
      .filter(x => x.s > 0)
      .toSorted((a, b) => (b.s - a.s) || (rank[b.r.kind] - rank[a.r.kind]) || a.r.title.localeCompare(b.r.title, 'de'))
      .map(x => x.r)
  })

  // at most 8 per kind, kinds in a fixed order
  const sections = computed(() => {
    const q = query.value?.trim()
    const byKind = Object.keys(KINDS).map(kind => ({
      title: !q && kind === 'page' ? 'Zuletzt geöffnet und Seiten' : KINDS[kind as Result['kind']],
      items: results.value.filter(r => r.kind === kind).slice(0, 8),
    }))
    return byKind.filter(s => s.items.length > 0)
  })
  const flat = computed(() => sections.value.flatMap(s => s.items))
  const activeId = computed(() => flat.value[active.value] ? `palette-${flat.value[active.value]!.key}` : undefined)

  watch(query, () => {
    active.value = 0
  })

  function move (by: number) {
    if (flat.value.length === 0) {
      return
    }
    active.value = (active.value + by + flat.value.length) % flat.value.length
    nextTick(() => document.querySelector(`#${CSS.escape(`palette-${flat.value[active.value]!.key}`)}`)?.scrollIntoView({ block: 'nearest' }))
  }

  function choose (r: Result | undefined) {
    if (!r) {
      return
    }
    remember(r)
    open.value = false
    if (r.run) {
      r.run()
    } else if (r.to) {
      router.push(r.to)
    }
  }

  async function load () {
    const org = session.org?.id
    if (!org || loadedFor === org) {
      return
    }
    loading.value = true
    const [persons, evs] = await Promise.all([
      supabase.from('persons').select('id, first_name, last_name, nickname, status, group_memberships(group_id)').eq('organization_id', org).neq('status', 'former').limit(1000),
      supabase.from('events').select('id, title, starts_at').eq('organization_id', org).gte('starts_at', new Date(Date.now() - 60 * 864e5).toISOString()).order('starts_at', { ascending: false }).limit(150),
    ])
    people.value = ((persons.data ?? []) as Array<{ id: string, first_name: string, last_name: string, nickname: string | null, group_memberships: Array<{ group_id: string }> }>).map(p => {
      const groupNames = p.group_memberships.map(m => organization.groupById.get(m.group_id)?.name ?? '').filter(Boolean)
      return {
        key: `person-${p.id}`,
        kind: 'person' as const,
        title: `${p.first_name} ${p.last_name}`,
        subtitle: [p.nickname, ...groupNames].filter(Boolean).join(' · '),
        icon: 'mdi-account-outline',
        to: { name: 'member', params: { id: p.id } },
        extra: [p.nickname, ...groupNames].filter((x): x is string => !!x),
      }
    })
    events.value = ((evs.data ?? []) as Array<{ id: string, title: string, starts_at: string }>).map(e => ({
      key: `event-${e.id}`,
      kind: 'event' as const,
      title: e.title,
      subtitle: new Date(e.starts_at).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }),
      icon: 'mdi-calendar-outline',
      to: { name: 'event', params: { id: e.id } },
    }))
    loadedFor = org
    loading.value = false
  }

  watch(open, isOpen => {
    if (isOpen) {
      previous = document.activeElement as HTMLElement | null
      query.value = ''
      active.value = 0
      load()
      nextTick(() => field.value?.focus())
    }
  })

  function restoreFocus () {
    previous?.focus?.()
  }
</script>

<style scoped>
.palette {
  max-height: min(640px, 90vh);
}
kbd {
  font-family: inherit;
  font-size: 0.75rem;
  padding: 1px 6px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 4px;
  background: rgba(var(--v-theme-on-surface), 0.04);
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
