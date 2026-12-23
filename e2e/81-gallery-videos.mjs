// Videos in galleries (#4): upload through the resumable endpoint (also across a broken connection), capture time and length from
// the MP4, poster frame from the browser, play in the lightbox with range requests, tagging on the poster, the same publishing rules
// as photos (public page), a video as event cover shows its poster.
import fs from 'node:fs'
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'
import { CLIP_MP4 } from './video-clip.mjs'

fs.mkdirSync('/w/photos', { recursive: true })
fs.writeFileSync('/w/photos/clip.mp4', Buffer.from(CLIP_MP4, 'base64'))
fs.writeFileSync('/w/photos/clip2.mp4', Buffer.from(CLIP_MP4, 'base64'))

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)
const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')

console.log('1. Upload a video to an event')
const [event] = await restWrite(page, 'POST', 'events', {
  organization_id: org.id, title: 'E2E Videoabend', starts_at: new Date(Date.now() - 864e5).toISOString(),
})
await page.goto(`${APP}/termine/${event.id}`)
await page.getByText('Noch keine Fotos.').waitFor({ timeout: 15_000 })
await page.locator('[data-test=video-input]').setInputFiles('/w/photos/clip.mp4')
await dialog(page).getByText('1 Video, aufgenommen 12.07.2025 11:30').waitFor({ timeout: 10_000 })
check(true, 'the dialog reads the capture time from the MP4')
await dialog(page).getByRole('button', { name: 'Hochladen' }).click()
await page.getByText('Video hochgeladen').waitFor({ timeout: 60_000 })
const [gallery] = await rest(page, `galleries?event_id=eq.${event.id}&select=id,public_slug`)
const [video] = await rest(page, `gallery_photos?gallery_id=eq.${gallery.id}&select=id,kind,mime_type,duration,width,height,size,taken_at,taken_at_source,path,thumbnail_path`)
check(video.kind === 'video' && video.mime_type === 'video/mp4' && video.path.endsWith('.mp4'), 'stored as a video, unchanged type', `${video.kind} ${video.mime_type} ${video.path}`)
check(video.size === Buffer.from(CLIP_MP4, 'base64').length, 'the file is stored as recorded (same size)', `${video.size}`)
check(Math.abs(video.duration - 2) < 0.1 && video.width === 320 && video.height === 240, 'length and size known', `${video.duration} ${video.width}x${video.height}`)
check(video.taken_at.startsWith('2025-07-12T09:30') && video.taken_at_source === 'video', 'capture time from the container', `${video.taken_at} ${video.taken_at_source}`)

console.log('2. The gallery shows and plays it')
await page.goto(`${APP}/fotos/${gallery.id}`)
const tile = page.locator(':is(.photo-grid, .wall) .tile').first()
await tile.locator('[data-test=video-badge]').waitFor({ timeout: 15_000 })
check((await tile.locator('[data-test=video-badge]').innerText()).includes('0:02'), 'the tile is marked as a video with its length')
await page.waitForTimeout(800)
check(await tile.locator('img').evaluate(i => i.complete && i.naturalWidth > 0), 'the poster frame loads')
await tile.click()
const player = page.locator('[data-test=lightbox-video]')
await player.waitFor({ timeout: 15_000 })
await page.waitForFunction(() => document.querySelector('[data-test=lightbox-video]')?.readyState >= 1, null, { timeout: 20_000 })
check(Math.abs(await player.evaluate(v => v.duration) - 2) < 0.1, 'the lightbox plays the video')
check(!!(await player.getAttribute('poster')), 'with the poster frame')
const range = await player.evaluate(async v => {
  const res = await fetch(v.currentSrc, { headers: { range: 'bytes=100-199' } })
  return { status: res.status, length: (await res.arrayBuffer()).byteLength, contentRange: res.headers.get('content-range') }
})
check(range.status === 206 && range.length === 100, 'the storage answers range requests (seeking, Safari)', JSON.stringify(range))
await shot(page, 'gallery-video-lightbox')
await page.keyboard.press('Escape')

console.log('3. A broken connection during the upload continues by itself')
{
  let broken = 0
  await page.route('**/storage/v1/upload/resumable/**', async route => {
    if (route.request().method() === 'PATCH' && broken === 0) {
      broken++
      await route.abort('connectionreset')
      return
    }
    await route.continue()
  })
  const seen = []
  page.on('request', r => r.url().includes('/upload/resumable') && seen.push(r.method()))
  await page.locator('[data-test=video-input]').setInputFiles('/w/photos/clip2.mp4')
  await dialog(page).getByRole('button', { name: 'Hochladen' }).click()
  let rows = []
  for (let i = 0; i < 60 && rows.length < 2; i++) {
    await page.waitForTimeout(1000)
    rows = await rest(page, `gallery_photos?gallery_id=eq.${gallery.id}&kind=eq.video&select=id,size`)
  }
  await page.unroute('**/storage/v1/upload/resumable/**')
  check(broken === 1 && seen.includes('HEAD'), 'after the break the upload asked how far it got and went on', seen.join(' '))
  check(rows.length === 2 && rows.every(r => r.size === video.size), 'both videos are there, complete')
}

console.log('4. Tagging on the poster frame, publishing like photos')
{
  await page.goto(`${APP}/fotos/${gallery.id}/personen?foto=${video.id}`)
  await page.locator('.face-canvas__surface').waitFor({ timeout: 15_000 })
  await page.getByText('Ein Video: Du markierst auf dem Vorschaubild').waitFor()
  check(true, 'the tagging page explains that a video is tagged on its poster frame')
  // nobody recognizable, approved: public once the gallery is published
  await restWrite(page, 'PATCH', `gallery_photos?id=eq.${video.id}`, { review: 'approved' })
  await page.evaluate(async id => {
    const cfg = await (await fetch('/config.json')).json()
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    await fetch('/rest/v1/rpc/set_faces_checked', {
      method: 'POST', headers: { 'apikey': cfg.supabase.anonKey, 'authorization': `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ photos: [id], checked: true }),
    })
  }, video.id)
  await restWrite(page, 'PATCH', `galleries?id=eq.${gallery.id}`, { published: true, published_at: new Date().toISOString() })

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' })
  const anon = await ctx.newPage()
  const res = await anon.request.get(`${APP}/api/public/galleries/${encodeURIComponent(gallery.public_slug)}`)
  const body = await res.json()
  check(body.photos.length === 1 && body.photos[0].kind === 'video' && !!body.photos[0].poster_url, 'the public gallery has only the approved, finished video', JSON.stringify(body.photos.map(p => p.kind)))
  await anon.goto(`${APP}/galerie/${encodeURIComponent(gallery.public_slug)}`)
  await anon.locator('.photo-grid .tile [data-test=video-badge]').waitFor({ timeout: 20_000 })
  await anon.locator('.photo-grid .tile').first().click()
  await anon.waitForFunction(() => document.querySelector('[data-test=lightbox-video]')?.readyState >= 1, null, { timeout: 20_000 })
  check(true, 'and plays it without login')
  await shot(anon, 'public-gallery-video-mobile')
  await ctx.close()
}

console.log('5. A video as event cover shows its poster frame')
{
  const [updated] = await restWrite(page, 'PATCH', `events?id=eq.${event.id}`, { cover_photo_id: video.id })
  check(updated.cover_path === video.path.replace(/\.mp4$/, '-md.jpg') && updated.cover_thumb_path === video.thumbnail_path, 'the cover is the poster, not the video', updated.cover_path)
}

check(errors.length === 0, 'no request errors', errors.join(' / '))
await browser.close()
finish()
