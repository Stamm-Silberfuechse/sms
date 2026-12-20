// Hooks, for org.admin (Verwaltung → Benachrichtigungen; the hooks themselves are read and written through the database's RLS):
//   POST /api/admin/hooks/:id/test?org=    runs the hook once with a made-up event, the caller counts as a recipient too
import { HttpError, requirePermission } from '../errors.js'
import { runHook } from '../hooks.js'

export default async function hooks (app, deps) {
  app.post('/api/admin/hooks/:id/test', async req => {
    const org = req.query.org
    await requirePermission(deps.db, req.claims, org, 'org.admin')
    const [hook] = await deps.db.asService(tx => tx`select * from public.hooks where id = ${req.params.id} and organization_id = ${org}`)
    if (!hook) {
      throw new HttpError(404, 'Diesen Hook gibt es nicht.')
    }
    const event = { type: 'hook', area: hook.area, event: hook.event, org, id: '00000000-0000-0000-0000-000000000000', title: 'Test', created_by: req.claims.sub, by: req.claims.sub }
    const result = await runHook(hook, event, deps, { keepActor: true })
    req.log.info({ hook: hook.id, by: req.claims.sub, ...result }, 'hook tested')
    return result
  })
}
