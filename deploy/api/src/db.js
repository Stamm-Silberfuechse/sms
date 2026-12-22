// The service connects like PostgREST does (role "authenticator") and switches roles per
// transaction: "authenticated" with the user's token claims (all row-level security applies), or
// "service_role" for its own bookkeeping.
import postgres from 'postgres'

export function createDb (url) {
  const sql = postgres(url, { max: 5, idle_timeout: 30, onnotice: () => {} })

  /** runs fn(tx) as the user the claims belong to */
  function asUser (claims, fn) {
    return sql.begin(async tx => {
      // sms.via_api: only sms-api may write the encrypted columns (app.guard_sealed_columns, #12); PostgREST can't set it
      await tx`select set_config('role', 'authenticated', true), set_config('request.jwt.claims', ${JSON.stringify(claims)}, true),
        set_config('sms.via_api', 'on', true)`
      return fn(tx)
    })
  }

  /**
   * runs fn(tx) as the backend (bypasses row-level security); actor = the login the backend acts for, recorded
   * in the activity log by the database triggers
   */
  function asService (fn, actor) {
    const claims = actor ? { role: 'service_role', actor } : { role: 'service_role' }
    return sql.begin(async tx => {
      await tx`select set_config('role', 'service_role', true), set_config('request.jwt.claims', ${JSON.stringify(claims)}, true)`
      return fn(tx)
    })
  }

  /** a named action in the organization's activity log (Verwaltung → Protokoll) */
  function logEvent (org, actor, action, area, label = '', details = {}, refs = {}) {
    return asService(tx => tx`select app.log_event(${org}, ${actor ?? null}, ${action}, ${area}, ${label}, ${tx.json(details)}, ${tx.json(refs)})`)
  }

  return { sql, asUser, asService, logEvent }
}
