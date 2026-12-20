// Group tree helpers.
import type { GroupNode } from '@/stores/organization'

/** the given groups and all groups below them */
export function withDescendants (tree: GroupNode[], ids: readonly string[]): string[] {
  const out = new Set<string>()
  const walk = (nodes: GroupNode[], inside: boolean) => {
    for (const n of nodes) {
      const take = inside || ids.includes(n.id)
      if (take) {
        out.add(n.id)
      }
      walk(n.children, take)
    }
  }
  walk(tree, false)
  return [...out]
}

/** the parent groups of a group, nearest first */
export function ancestors (tree: GroupNode[], id: string): GroupNode[] {
  const path: GroupNode[] = []
  const find = (nodes: GroupNode[]): boolean => nodes.some(n => {
    if (n.id === id) {
      return true
    }
    path.push(n)
    if (find(n.children)) {
      return true
    }
    path.pop()
    return false
  })
  return find(tree) ? path.toReversed() : []
}

/** the groups without those that sit below another of them (a group already reaches its subgroups) */
export function topmost (tree: GroupNode[], ids: readonly string[]): string[] {
  return ids.filter(id => !ancestors(tree, id).some(a => ids.includes(a.id)))
}
