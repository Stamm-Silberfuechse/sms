// The organization chart: the group tree with the people of each group, built from the groups, the group leaders
// (automatic) and the offices kept by hand (org_positions).
import type { GroupNode } from '@/stores/organization'

export interface ChartPerson {
  person_id: string
  first_name: string
  last_name: string
  nickname: string | null
  photo_path: string | null
}

/** an office kept by hand: "Stammesführung", "Kassenwart" ... */
export interface OfficeRow extends ChartPerson { id: string, title: string, group_id: string | null }
export interface LeaderRow extends ChartPerson { group_id: string }
export interface ChartData { positions: OfficeRow[], leaders: LeaderRow[] }

export interface ChartEntry {
  /** the office (editable) or the leadership of the group (automatic, no id) */
  office: OfficeRow | null
  title: string
  person: ChartPerson
}

export interface ChartNode {
  /** the group; none for the top of an organization with several top groups */
  group: GroupNode | null
  name: string
  entries: ChartEntry[]
  children: ChartNode[]
}

/**
 * One top group (the Stamm) is the top of the chart, and the offices without a group stand in it. With several top
 * groups (or none) the organization itself is the top, so those offices have a place too.
 */
export function buildChart (tree: GroupNode[], data: ChartData, orgName: string): ChartNode {
  const node = (group: GroupNode): ChartNode => ({
    group,
    name: group.name,
    entries: [
      ...data.positions.filter(o => o.group_id === group.id).map(o => ({ office: o, title: o.title, person: o })),
      ...data.leaders.filter(l => l.group_id === group.id).map(l => ({ office: null, title: 'Leitung', person: l })),
    ],
    children: group.children.map(c => node(c)),
  })
  const top = data.positions.filter(o => o.group_id === null).map(o => ({ office: o, title: o.title, person: o }))
  if (tree.length === 1) {
    const root = node(tree[0]!)
    root.entries.unshift(...top)
    return root
  }
  return { group: null, name: orgName, entries: top, children: tree.map(g => node(g)) }
}
