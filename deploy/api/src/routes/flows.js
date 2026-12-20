// Authentik's flows in the app's own design (see ../flows.js).
//   POST   /api/public/flows                    {flow: registration|recovery|invitation, token?}  -> {id, challenge}
//   POST   /api/public/flows/:id/step           the answer to the challenge                       -> {id, challenge}
//   POST   /api/account/security                opens the person's security page (asks for the password)
//   POST   /api/account/security/:id/step       the answer to the challenge
//   POST   /api/account/security/:id/flow       {flow: profile|password|totp|static}      (after confirming)
//   GET    /api/account/security/:id/devices    the second factors
//   DELETE /api/account/security/:id/devices/:kind/:pk
//   DELETE /api/account/security/:id            closes the session
import { HttpError } from '../errors.js'
import { FlowError } from '../flows.js'

export default async function flowRoutes (app, { authentik, flows }) {
  // Authentik's own errors are the person's business, not a crash
  const guard = fn => async (req, reply) => {
    try {
      return await fn(req, reply)
    } catch (error) {
      if (error instanceof FlowError) {
        throw new HttpError(error.status, error.message)
      }
      throw error
    }
  }

  app.post('/api/public/flows', guard(async req => {
    const { flow, token } = req.body ?? {}
    return flows.openPublic({ flow, token, ip: req.ip })
  }))
  app.post('/api/public/flows/:id/step', guard(async req => flows.step(req.params.id, req.body, { ip: req.ip })))
  app.delete('/api/public/flows/:id', guard(async req => {
    flows.close(req.params.id)
    return {}
  }))

  const sub = req => ({ sub: req.claims.sub, ip: req.ip })

  app.post('/api/account/security', guard(async req => {
    if (!authentik.configured) {
      throw new HttpError(503, 'Die Anbindung an Authentik ist nicht eingerichtet (AUTHENTIK_API_TOKEN).')
    }
    const me = await authentik.userByUuid(req.claims.sub)
    if (!me?.email) {
      throw new HttpError(404, 'Dein Login wurde nicht gefunden.')
    }
    return flows.openAccount({ sub: req.claims.sub, email: me.email, pk: me.pk, ip: req.ip })
  }))
  app.post('/api/account/security/:id/step', guard(async req => flows.step(req.params.id, req.body, sub(req))))
  app.post('/api/account/security/:id/flow', guard(async req => flows.startAccountFlow(req.params.id, req.body?.flow, sub(req))))
  app.get('/api/account/security/:id/devices', guard(async req => ({ devices: await flows.devices(req.params.id, sub(req)) })))
  app.delete('/api/account/security/:id/devices/:kind/:pk', guard(async req => {
    await flows.deleteDevice(req.params.id, req.params.kind, req.params.pk, sub(req))
    return {}
  }))
  app.delete('/api/account/security/:id', guard(async req => {
    flows.close(req.params.id, sub(req))
    return {}
  }))
}
