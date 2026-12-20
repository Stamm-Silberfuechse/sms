// Where the files live, for platform administrators (who are also org.admin) (Verwaltung → Organisation → Speicher):
//   GET  /api/admin/storage/target?org=        what is used now, what is being moved to, progress of the move
//   POST /api/admin/storage/target/test         { org, target | use_saved }  can the target be written?
//   POST /api/admin/storage/target/move         { org, target }  save it and start copying everything there
//   POST /api/admin/storage/target/switch       { org }  copy what is new, check, switch over
//   POST /api/admin/storage/target/cancel       { org }  drop a move that is not finished
// Only available when Storage runs behind the gateway (STORAGE_BACKEND=s3; deploy/storage-gateway.sh); credentials are stored encrypted.
import { HttpError, requirePermission, requirePlatformAdmin } from '../errors.js'

export default async function storageRoutes (app, { db, target, enabled }) {
  // the storage is one for the whole installation: not for the org.admin of some organization, only for a platform administrator (#243)
  const allowed = async (req, org) => {
    await requirePermission(db, req.claims, org, 'org.admin')
    await requirePlatformAdmin(db, req.claims)
  }

  function gatewayOnly () {
    if (!enabled) {
      throw new HttpError(409, 'Der Speicher-Dienst (Gateway) ist auf diesem Server noch nicht eingerichtet. Siehe deploy/storage-gateway.sh.')
    }
  }

  app.get('/api/admin/storage/target', async req => {
    await allowed(req, req.query.org)
    if (!enabled) {
      return { mode: 'legacy' }
    }
    return target.status()
  })

  app.post('/api/admin/storage/target/test', async req => {
    const b = req.body ?? {}
    await allowed(req, b.org)
    gatewayOnly()
    return target.test(b.target, { useSaved: b.use_saved === true })
  })

  app.post('/api/admin/storage/target/move', async req => {
    const b = req.body ?? {}
    await allowed(req, b.org)
    gatewayOnly()
    await target.startMove(b.target, req.claims.sub)
    await db.logEvent(b.org, req.claims.sub, 'update', 'storage', `Umzug zu „${b.target?.kind}“ gestartet`, { to: b.target?.kind })
    return target.status()
  })

  app.post('/api/admin/storage/target/switch', async req => {
    const org = req.body?.org
    await allowed(req, org)
    gatewayOnly()
    const done = await target.switchOver(req.claims.sub)
    await db.logEvent(org, req.claims.sub, 'update', 'storage', 'Speicher umgeschaltet', done)
    return { ...(await target.status()), done }
  })

  app.post('/api/admin/storage/target/cancel', async req => {
    const org = req.body?.org
    await allowed(req, org)
    gatewayOnly()
    await target.cancel(req.claims.sub)
    return target.status()
  })
}
