import assert from 'node:assert/strict'
import { test } from 'node:test'
import sharp from 'sharp'
import { checkSignature } from '../src/signature.js'

const url = png => `data:image/png;base64,${png.toString('base64')}`

/** a white field of the given size, with a black stroke of the given thickness across it (none: empty) */
async function field (width, height, stroke = 0) {
  const base = sharp({ create: { width, height, channels: 3, background: '#ffffff' } })
  if (stroke === 0) {
    return base.png().toBuffer()
  }
  const line = await sharp({ create: { width: width - 40, height: stroke, channels: 3, background: '#000000' } }).png().toBuffer()
  return base.composite([{ input: line, left: 20, top: Math.floor(height / 2) }]).png().toBuffer()
}

test('a drawn signature is accepted and comes out as the same PNG', async () => {
  const png = await field(600, 200, 4)
  assert.deepEqual(await checkSignature(url(png)), png)
})

test('an empty field is not a signature', async () => {
  await assert.rejects(checkSignature(url(await field(600, 200))), /unterschreibe/)
  // a single dot is not either
  await assert.rejects(checkSignature(url(await field(600, 200, 1).then(() => sharp({ create: { width: 600, height: 200, channels: 3, background: '#fff' } }).composite([{ input: Buffer.from([0, 0, 0]), raw: { width: 1, height: 1, channels: 3 }, left: 5, top: 5 }]).png().toBuffer()))), /unterschreibe/)
})

test('missing, other formats, tampered or silly sizes are refused', async () => {
  await assert.rejects(checkSignature(undefined), /unterschreibe/)
  await assert.rejects(checkSignature(''), /unterschreibe/)
  await assert.rejects(checkSignature('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), /unterschreibe/)
  await assert.rejects(checkSignature(`data:image/png;base64,${Buffer.from('not a picture at all').toString('base64')}`), /ungültig/)
  await assert.rejects(checkSignature(url(await sharp({ create: { width: 600, height: 200, channels: 3, background: '#000' } }).jpeg().toBuffer()).replace('png', 'png')), /ungültig/)
  await assert.rejects(checkSignature(url(await field(50, 20, 2))), /ungültig/, 'too small')
  await assert.rejects(checkSignature(url(await field(3000, 1000, 40))), /ungültig/, 'too big')
  const black = await sharp({ create: { width: 600, height: 200, channels: 3, background: '#000000' } }).png().toBuffer()
  await assert.rejects(checkSignature(url(black)), /ungültig/, 'a black field is no signature')
})
