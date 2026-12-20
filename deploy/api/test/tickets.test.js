import assert from 'node:assert/strict'
import test from 'node:test'
import { ticketPushText } from '../src/routes/tickets.js'

test('the push says the answer, or else what the status means', () => {
  assert.equal(ticketPushText({ answer: '<p>Ist <b>behoben</b>.</p>', status: 'erledigt' }), 'Ist behoben .')
  assert.equal(ticketPushText({ answer: '', status: 'erledigt' }), 'Dein Feedback ist erledigt.')
  assert.equal(ticketPushText({ answer: '  ', status: 'abgelehnt' }), 'Dein Feedback wird nicht umgesetzt.')
})
