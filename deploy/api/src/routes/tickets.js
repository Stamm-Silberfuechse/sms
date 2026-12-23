// Feedback tickets (#271):
//   POST /api/tickets/:id/notify?org=   tells the reporter by push that the ticket was answered or closed (the answer, or the new status)
import { HttpError, requirePermission } from '../errors.js'
import { plainText } from './announcements.js'

const STATUS_TEXT = {
  offen: 'Dein Feedback ist angekommen.',
  in_arbeit: 'Wir kümmern uns darum.',
  erledigt: 'Dein Feedback ist erledigt.',
  abgelehnt: 'Dein Feedback wird nicht umgesetzt.',
}

/** what the notification says: the answer if there is one, else what the status means */
export function ticketPushText (t) {
  const answer = plainText(t.answer)
  return answer || STATUS_TEXT[t.status] || STATUS_TEXT.offen
}

export default async function tickets (app, { db, push }) {
  app.post('/api/tickets/:id/notify', async req => {
    const org = req.query.org
    await requirePermission(db, req.claims, org, 'tickets.write')
    const [t] = await db.asService(tx => tx`
      select id, created_by, status, answer from public.tickets where id = ${req.params.id} and organization_id = ${org}`)
    if (!t) {
      throw new HttpError(404, 'Dieses Ticket gibt es nicht.')
    }
    if (t.created_by === req.claims.sub) {
      throw new HttpError(400, 'Das Ticket ist von dir selbst, eine Benachrichtigung ist nicht nötig.')
    }
    const sent = await push.sendToAccounts([t.created_by], { title: 'Dein Feedback', body: ticketPushText(t), url: '/konto', topic: 'ticket' }, 'personal', { org })
    await db.asService(tx => tx`update public.tickets set notified_at = now() where id = ${t.id}`)
    req.log.info({ ticket: t.id, sent }, 'ticket reporter notified')
    return { sent }
  })
}
