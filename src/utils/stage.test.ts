import { describe, expect, it } from 'vitest'
import { stageBadge } from './stage'

describe('stageBadge', () => {
  it('names dev and beta, shows nothing in production', () => {
    expect(stageBadge('development')?.label).toBe('Dev')
    expect(stageBadge('beta')?.label).toBe('Beta')
    expect(stageBadge('staging')?.label).toBe('Test')
    expect(stageBadge('production')).toBeNull()
    expect(stageBadge(undefined)).toBeNull()
    expect(stageBadge('something-else')).toBeNull()
  })
})
