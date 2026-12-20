import type { GroupNode } from '@/stores/organization'
import { describe, expect, it } from 'vitest'
import { ancestors, topmost, withDescendants } from './groups'

const node = (id: string, children: GroupNode[] = []) => ({ id, children } as unknown as GroupNode)
const tree = [node('stamm', [node('trupp', [node('sippe1'), node('sippe2')]), node('meute')])]

describe('groups', () => {
  it('includes all groups below', () => {
    expect(withDescendants(tree, ['trupp']).toSorted()).toEqual(['sippe1', 'sippe2', 'trupp'])
    expect(withDescendants(tree, ['meute', 'sippe2']).toSorted()).toEqual(['meute', 'sippe2'])
    expect(withDescendants(tree, [])).toEqual([])
  })

  it('finds the groups above, nearest first', () => {
    expect(ancestors(tree, 'sippe1').map(n => n.id)).toEqual(['trupp', 'stamm'])
    expect(ancestors(tree, 'stamm')).toEqual([])
    expect(ancestors(tree, 'unknown')).toEqual([])
  })

  it('keeps only the topmost groups', () => {
    expect(topmost(tree, ['sippe1', 'trupp', 'meute'])).toEqual(['trupp', 'meute'])
    expect(topmost(tree, ['sippe1', 'sippe2'])).toEqual(['sippe1', 'sippe2'])
    expect(topmost(tree, ['sippe2', 'stamm'])).toEqual(['stamm'])
  })
})
