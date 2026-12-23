import type { AwardStage, AwardTrack, FieldDefinition, FieldSection, Group, GroupKind } from '@/types/db'
// Data of the current organization that many pages share: groups, group kinds, fields, calendars,
// awards (Halstücher with their stages), the color palette.
// Groups stay live through Realtime.
import type { RealtimeChannel } from '@supabase/supabase-js'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { supabase } from '@/plugins/supabase'
import { type PaletteColor, themeColor } from '@/utils/colors'

export interface Calendar { id: string, key: string, name: string, description: string, sort: number, registration_enabled: boolean, in_chronik: boolean, on_website: boolean, visibility: 'all' | 'groups', group_ids: string[], color: string | null, google_calendar_id: string | null, google_details: boolean }

export interface GroupNode extends Group {
  children: GroupNode[]
  depth: number
}

export const useOrganizationStore = defineStore('organization', () => {
  const orgId = ref<string | null>(null)
  const groups = ref<Group[]>([])
  const kinds = ref<GroupKind[]>([])
  const fields = ref<FieldDefinition[]>([])
  const calendars = ref<Calendar[]>([])
  const awardTracks = ref<AwardTrack[]>([])
  const awardStages = ref<AwardStage[]>([])
  const colors = ref<PaletteColor[]>([])
  let channel: RealtimeChannel | null = null

  const groupById = computed(() => new Map(groups.value.map(g => [g.id, g])))
  const kindByKey = computed(() => new Map(kinds.value.map(k => [k.key, k])))
  const trackByKey = computed(() => new Map(awardTracks.value.map(t => [t.key, t])))
  const stageByKey = computed(() => new Map(awardStages.value.map(s => [s.key, s])))
  /** tracks with their stages, in order */
  const awards = computed(() => awardTracks.value.map(track => ({
    ...track, stages: awardStages.value.filter(s => s.track === track.key),
  })))

  /** groups as a tree, siblings by sort order then name */
  const tree = computed<GroupNode[]>(() => {
    const nodes = new Map<string, GroupNode>(groups.value.map(g => [g.id, { ...g, children: [], depth: 0 }]))
    const roots: GroupNode[] = []
    for (const node of nodes.values()) {
      const parent = node.parent_id ? nodes.get(node.parent_id) : undefined
      if (parent) {
        parent.children.push(node)
      } else {
        roots.push(node)
      }
    }
    const order = (list: GroupNode[], depth: number) => {
      list.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'de'))
      for (const n of list) {
        n.depth = depth
        order(n.children, depth + 1)
      }
    }
    order(roots, 0)
    return roots
  })

  /** all groups in tree order (for selects and lists) */
  const flatGroups = computed<GroupNode[]>(() => {
    const out: GroupNode[] = []
    const walk = (list: GroupNode[]) => {
      for (const n of list) {
        out.push(n)
        walk(n.children)
      }
    }
    walk(tree.value)
    return out
  })

  /** the palette as choices for color fields (value = the theme color name) */
  const colorItems = computed(() => colors.value.map(c => ({ title: c.name, value: themeColor(c.key) })))

  async function loadColors () {
    const { data, error } = await supabase.from('organization_colors').select('*').eq('organization_id', orgId.value!).order('sort').order('name')
    if (error) {
      throw error
    }
    colors.value = data as PaletteColor[]
  }

  /** the calendars a group is assigned to */
  const calendarsOfGroup = (groupId: string) => calendars.value.filter(c => c.group_ids.includes(groupId))

  function fieldsOf (section: FieldSection): FieldDefinition[] {
    return fields.value.filter(f => f.section === section && f.active).toSorted((a, b) => a.sort - b.sort)
  }

  /** color of a group: its own, else its kind's */
  function groupColor (group: Group | undefined): string {
    return group?.color ?? (group?.kind ? kindByKey.value.get(group.kind)?.color : undefined) ?? 'grey'
  }

  async function loadGroups () {
    const { data, error } = await supabase.from('groups').select('*').eq('organization_id', orgId.value!)
    if (error) {
      throw error
    }
    groups.value = data as Group[]
  }

  /** loads again even if this organization is loaded (after settings changed) */
  async function reload (id: string) {
    orgId.value = null
    await load(id)
  }

  async function load (id: string) {
    if (orgId.value === id) {
      return
    }
    orgId.value = id
    const [k, f, c, t, s] = await Promise.all([
      supabase.from('group_kinds').select('*').eq('organization_id', id).order('sort'),
      supabase.from('field_definitions').select('*').eq('organization_id', id),
      supabase.from('calendars').select('id, key, name, description, sort, registration_enabled, in_chronik, on_website, visibility, color, google_calendar_id, google_details, calendar_groups(group_id)').eq('organization_id', id).order('sort'),
      supabase.from('award_tracks').select('*').eq('organization_id', id).order('sort'),
      supabase.from('award_stages').select('*').eq('organization_id', id).order('sort'),
      loadGroups(),
      loadColors(),
    ])
    for (const res of [k, f, c, t, s]) {
      if (res.error) {
        throw res.error
      }
    }
    kinds.value = k.data as GroupKind[]
    fields.value = f.data as FieldDefinition[]
    calendars.value = (c.data as unknown as Array<Omit<Calendar, 'group_ids'> & { calendar_groups: Array<{ group_id: string }> }>)
      .map(({ calendar_groups, ...cal }) => ({ ...cal, group_ids: calendar_groups.map(g => g.group_id) }))
    awardTracks.value = t.data as AwardTrack[]
    awardStages.value = s.data as AwardStage[]

    await channel?.unsubscribe()
    channel = supabase.channel(`groups-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'groups', filter: `organization_id=eq.${id}` },
        () => loadGroups())
      .subscribe()
  }

  return {
    groups, kinds, fields, calendars, awardTracks, awardStages, awards, colors, colorItems, loadColors, groupById, kindByKey, trackByKey, stageByKey,
    tree, flatGroups, calendarsOfGroup, fieldsOf, groupColor, load, reload, loadGroups,
  }
})
