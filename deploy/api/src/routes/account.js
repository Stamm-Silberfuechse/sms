// "Mein Konto": what a signed-in login may do with its own account. Always the caller's own account (claims.sub).
// Password, name/e-mail and second factors are changed in Authentik's own flows (links in the app); not here.
//   POST /api/account/sessions/end     sign out on all devices (logged in every organization the login belongs to, #123)
import { HttpError } from '../errors.js'

export default async function account (app, { authentik, db = null }) {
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
    if (db) {
      // the sessions are gone either way; a log that can't be written must not make it look as if they weren't
      try {
        const orgs = await db.asUser(req.claims, tx => tx`select id from public.organizations where app.is_member(id)`)
        for (const { id } of orgs) {
          await db.logEvent(id, req.claims.sub, 'sessions_end', 'account', me.name ?? '', { sessions: sessions.length })
        }
      } catch (error) {
        req.log.warn({ err: error }, 'signing out everywhere could not be logged')
      }
    }
    return { ended: sessions.length }
  })
}
