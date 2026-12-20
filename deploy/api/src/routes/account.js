// "Mein Konto": what a signed-in login may do with its own account. Always the caller's own account (claims.sub).
// Password, name/e-mail and second factors are changed in Authentik's own flows (links in the app); not here.
//   POST /api/account/sessions/end     sign out on all devices
import { HttpError } from '../errors.js'

export default async function account (app, { authentik }) {
  app.post('/api/account/sessions/end', async req => {
    if (!authentik.configured) {
      throw new HttpError(503, 'Die Anbindung an Authentik ist nicht eingerichtet (AUTHENTIK_API_TOKEN).')
    }
    const me = await authentik.userByUuid(req.claims.sub)
    if (!me) {
      throw new HttpError(404, 'Dein Login wurde nicht gefunden.')
    }
    const sessions = await authentik.sessionsOf(me.username)
    await Promise.all(sessions.map(s => authentik.endSession(s.uuid)))
    return { ended: sessions.length }
  })
}
