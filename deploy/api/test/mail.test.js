import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mailBody, richTextToHtml, textToHtml } from '../src/mail.js'

test('plain text: paragraphs, line breaks, links, escaping', () => {
  const html = textToHtml('Hallo <alle>,\n\nam Samstag:\nhttps://example.org/hike.')
  assert.match(html, /<p style="margin:0 0 16px">Hallo &lt;alle&gt;,<\/p>/)
  assert.match(html, /am Samstag:<br><a href="https:\/\/example.org\/hike">https:\/\/example.org\/hike<\/a>\./)
})

test('rich text keeps the editor elements and adds inline styles', () => {
  const html = richTextToHtml('<h2>Pfingstlager</h2><p>Mit <strong>Zelt</strong> und <a href="https://example.org">Liste</a></p><ul><li>Isomatte</li></ul>', '#8d1d23')
  assert.match(html, /<h2 style="font-size:20px[^"]*">Pfingstlager<\/h2>/)
  assert.match(html, /<strong>Zelt<\/strong>/)
  assert.match(html, /<a href="https:\/\/example.org" style="color:#8d1d23" target="_blank" rel="noopener">Liste<\/a>/)
  assert.match(html, /<ul style="[^"]+"><li style="[^"]+">Isomatte<\/li><\/ul>/)
})

test('rich text drops scripts, event handlers, foreign styles and unsafe links', () => {
  const html = richTextToHtml('<p onclick="x()" style="position:fixed">Hi<script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">klick</a><iframe src="https://evil"></iframe></p>')
  assert.ok(!/script|onclick|onerror|iframe|img|javascript|position/i.test(html), html)
  assert.match(html, /Hi/)
  assert.match(html, /klick/)
})

test('mailBody prefers rich text, falls back to plain text and ignores stored full mails', () => {
  assert.match(mailBody({ body_html: '<p>Rich</p>', body_plain: 'Plain' }), /Rich/)
  assert.match(mailBody({ body_html: '', body_plain: 'Plain' }), /Plain/)
  assert.match(mailBody({ body_html: '<!doctype html><html>alt</html>', body_plain: 'Plain' }), /Plain/)
})
