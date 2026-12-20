// Claims for reimbursement (Auslagen): statuses, who may do what next. The database enforces all of it; this only decides which buttons to show.
import type { LedgerClaim } from '@/types/db'

export const CLAIM_STATUS: Record<LedgerClaim['status'], { title: string, color: string, icon: string }> = {
  submitted: { title: 'Eingereicht', color: 'primary', icon: 'mdi-send-outline' },
  checked: { title: 'Geprüft', color: 'info', icon: 'mdi-check' },
  approved: { title: 'Genehmigt', color: 'success', icon: 'mdi-check-all' },
  rejected: { title: 'Abgelehnt', color: 'error', icon: 'mdi-close-circle-outline' },
  paid: { title: 'Erstattet', color: 'success', icon: 'mdi-cash-check' },
}

export type ClaimAction = 'check' | 'approve' | 'reject' | 'pay'

/** the steps a login can take on a claim: never on its own claim; checking and paying need ledger.write, approving ledger.approve */
export function claimActions (claim: Pick<LedgerClaim, 'status' | 'created_by'>, me: string, can: (permission: 'ledger.write' | 'ledger.approve') => boolean): ClaimAction[] {
  if (claim.created_by === me) {
    return []
  }
  const out: ClaimAction[] = []
  if (claim.status === 'submitted' && can('ledger.write')) {
    out.push('check')
  }
  if (claim.status === 'checked' && can('ledger.approve')) {
    out.push('approve')
  }
  if (claim.status === 'approved' && can('ledger.write')) {
    out.push('pay')
  }
  if (['submitted', 'checked', 'approved'].includes(claim.status) && (can('ledger.write') || can('ledger.approve'))) {
    out.push('reject')
  }
  return out
}
