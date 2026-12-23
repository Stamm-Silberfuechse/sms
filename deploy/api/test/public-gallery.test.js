import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import Fastify from 'fastify'
import publicRoutes from '../src/routes/public.js'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

/** a database with one published gallery holding a photo and a video (both public by app.photo_is_public) */
async function setup () {
  const tx = strings => {
    const text = strings.join('?')
    if (/from public\.galleries/.test(text)) {
      return Promise.resolve([{ id: 'g1', title: 'Sommerlager', description: '', report_html: null }])
    }
    if (/from public\.gallery_photos/.test(text)) {
      assert.match(text, /app\.photo_is_public\(p\)/, 'only public items')
      return Promise.resolve([
        { id: 'p1', kind: 'photo', duration: null, path: 'o/g1/p1.jpg', thumbnail_path: 'o/g1/p1-thumb.jpg', poster_path: 'o/g1/p1-md.jpg', width: 2048, height: 1365, caption: '', taken_at: null },
        { id: 'v1', kind: 'video', duration: 7.5, path: 'o/g1/v1.mp4', thumbnail_path: 'o/g1/v1-thumb.jpg', poster_path: 'o/g1/v1-md.jpg', width: 1920, height: 1080, caption: 'Lagerfeuer', taken_at: null },
      ])
    }
    return Promise.resolve([])
  }
  const signed = []
  globalThis.fetch = async (url, init) => {
    const { paths } = JSON.parse(init.body)
    signed.push(...paths)
    return Response.json(paths.map(path => ({ path, signedURL: `/object/sign/gallery/${path}?token=t` })))
  }
  const app = Fastify()
  await app.register(publicRoutes, { db: { asService: fn => fn(tx) }, storageUrl: 'http://storage:5000', serviceKey: 'k', publicUrl: 'https://sms.example' })
  return { app, signed }
}

test('a public gallery lists videos with their file, poster frame and duration (#4)', async () => {
  const { app, signed } = await setup()
  const res = await app.inject({ method: 'GET', url: '/api/public/galleries/sommer' })
  assert.equal(res.statusCode, 200)
  const [photo, video] = res.json().photos
  assert.equal(photo.kind, 'photo')
  assert.equal(photo.poster_url, undefined, 'a photo needs no poster')
  assert.ok(!signed.includes('o/g1/p1-md.jpg'), 'and its medium copy is not signed')
  assert.equal(video.kind, 'video')
  assert.equal(video.duration, 7.5)
  assert.equal(video.url, 'https://sms.example/storage/v1/object/sign/gallery/o/g1/v1.mp4?token=t')
  assert.equal(video.poster_url, 'https://sms.example/storage/v1/object/sign/gallery/o/g1/v1-md.jpg?token=t')
  assert.equal(video.thumbnail_url, 'https://sms.example/storage/v1/object/sign/gallery/o/g1/v1-thumb.jpg?token=t')
})
