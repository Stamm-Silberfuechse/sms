import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { isOriginal, makeVariant, missingVariants, variantName, VARIANTS } from '../src/thumbs.js'

const picture = (width, height) => sharp({ create: { width, height, channels: 3, background: '#c33' } }).jpeg().toBuffer()

test('copies are named next to the original', () => {
  assert.equal(variantName('o/p/abc.jpg', '-sm'), 'o/p/abc-sm.jpg')
  assert.equal(isOriginal('o/p/abc.jpg'), true)
  assert.equal(isOriginal('o/p/abc-sm.jpg'), false)
  assert.equal(isOriginal('o/p/abc-thumb.jpg'), false)
  assert.equal(isOriginal('o/p/notes.txt'), false)
})

test('only originals without their copies are listed', () => {
  const names = ['o/a/1.jpg', 'o/a/1-md.jpg', 'o/a/1-thumb.jpg', 'o/a/2.jpg', 'o/a/2-thumb.jpg']
  const missing = missingVariants('gallery', names).map(m => `${m.name}${m.variant.suffix}`)
  assert.deepEqual(missing, ['o/a/2.jpg-md'])
  assert.deepEqual(missingVariants('avatars', ['x/1.jpg', 'x/1-sm.jpg']), [])
  assert.deepEqual(missingVariants('events', ['x/1.jpg']), [])
})

test('avatars become small squares, photos keep their proportions and are never enlarged', async () => {
  const small = await sharp(await makeVariant(await picture(600, 400), VARIANTS.avatars[0])).metadata()
  assert.deepEqual([small.width, small.height], [128, 128])
  const [md] = VARIANTS.gallery
  const wide = await sharp(await makeVariant(await picture(2048, 1024), md)).metadata()
  assert.deepEqual([wide.width, wide.height], [1024, 512])
  const tiny = await sharp(await makeVariant(await picture(300, 200), md)).metadata()
  assert.deepEqual([tiny.width, tiny.height], [300, 200])
})
