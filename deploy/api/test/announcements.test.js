import assert from 'node:assert/strict'
import test from 'node:test'
import { plainText } from '../src/routes/announcements.js'

test('the push text is the plain text of the rich text, shortened', () => {
  assert.equal(plainText('<p>Hallo <b>Welt</b></p><p>Bis&nbsp;bald &amp; Gut Pfad</p>'), 'Hallo Welt Bis bald & Gut Pfad')
  assert.equal(plainText(''), '')
  const long = plainText(`<p>${'a'.repeat(300)}</p>`)
  assert.equal(long.length, 120)
  assert.ok(long.endsWith('…'))
})
