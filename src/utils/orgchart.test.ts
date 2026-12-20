import type { GroupNode } from '@/stores/organization'
import { describe, expect, it } from 'vitest'
import { buildChart, type ChartData, type ChartPerson } from './orgchart'

function group (id: string, name: string, children: GroupNode[] = []): GroupNode {
  return { id, name, organization_id: 'o', parent_id: null, kind: null, color: null, sort: 0, children, depth: 0 }
}
function who (id: string, first: string): ChartPerson {
  return { person_id: id, first_name: first, last_name: 'X', nickname: null, photo_path: null }
}

describe('buildChart', () => {
  const tree = [group('stamm', 'Stamm', [group('meute', 'Meute'), group('trupp', 'Trupp', [group('sippe', 'Sippe')])])]
  const data: ChartData = {
    positions: [
      { ...who('p1', 'Sven'), id: 'o1', title: 'Stammesführung', group_id: null },
      { ...who('p2', 'Karla'), id: 'o2', title: 'Kuratin', group_id: 'trupp' },
    ],
    leaders: [{ ...who('p3', 'Lea'), group_id: 'meute' }],
  }

  it('puts the offices without a group into the single top group', () => {
    const chart = buildChart(tree, data, 'Org')
    expect(chart.name).toBe('Stamm')
    expect(chart.entries.map(e => e.title)).toEqual(['Stammesführung'])
    expect(chart.entries[0]!.office?.id).toBe('o1')
  })

  it('shows leaders (automatic) and offices of a group in its node', () => {
    const [meute, trupp] = buildChart(tree, data, 'Org').children
    expect(meute!.entries.map(e => [e.title, e.office])).toEqual([['Leitung', null]])
    expect(trupp!.entries.map(e => e.person.first_name)).toEqual(['Karla'])
    expect(trupp!.children.at(0)!.name).toBe('Sippe')
  })

  it('takes the organization as the top when there are several top groups', () => {
    const chart = buildChart([group('a', 'A'), group('b', 'B')], data, 'Org')
    expect(chart.group).toBeNull()
    expect(chart.name).toBe('Org')
    expect(chart.children.map(c => c.name)).toEqual(['A', 'B'])
    expect(chart.entries.map(e => e.title)).toEqual(['Stammesführung'])
  })
})
