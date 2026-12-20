import { describe, expect, it } from 'vitest'
import { claimActions } from './ledgerClaims'

const treasurer = (p: string) => p === 'ledger.write'
const board = (p: string) => p === 'ledger.approve'
const claim = (status: 'submitted' | 'checked' | 'approved' | 'rejected' | 'paid', by = 'helper') => ({ status, created_by: by })

describe('claim actions', () => {
  it('lets the treasurer check and pay, the Stammesführung approve', () => {
    expect(claimActions(claim('submitted'), 'kasse', treasurer)).toEqual(['check', 'reject'])
    expect(claimActions(claim('checked'), 'kasse', treasurer)).toEqual(['reject'])
    expect(claimActions(claim('checked'), 'stafue', board)).toEqual(['approve', 'reject'])
    expect(claimActions(claim('approved'), 'kasse', treasurer)).toEqual(['pay', 'reject'])
  })

  it('never on one\'s own claim', () => {
    expect(claimActions(claim('submitted', 'kasse'), 'kasse', treasurer)).toEqual([])
  })

  it('nothing for finished claims or without a right', () => {
    expect(claimActions(claim('paid'), 'kasse', treasurer)).toEqual([])
    expect(claimActions(claim('rejected'), 'kasse', treasurer)).toEqual([])
    expect(claimActions(claim('submitted'), 'someone', () => false)).toEqual([])
  })
})
