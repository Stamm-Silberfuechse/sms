// The cover of a video (#70): a video the browser can't decode gets its poster from the server (ffmpeg) instead of a placeholder;
// in "Video bearbeiten" the cover is picked on the timeline (strip of frames + slider), for every codec. Only who may edit may.
import fs from 'node:fs'
import { chromium } from 'playwright'
import { accounts, apiCall, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'
import { CLIP_HEVC } from './video-clip-hevc.mjs'

fs.mkdirSync('/w/photos', { recursive: true })
fs.writeFileSync('/w/photos/clip-hevc.mp4', Buffer.from(CLIP_HEVC, 'base64'))

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)
const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')
const [event] = await restWrite(page, 'POST', 'events', {
  organization_id: org.id, title: 'E2E Cover', starts_at: new Date(Date.now() - 864e5).toISOString(),
})
// what the tile shows: its picture's size and a fingerprint of its bytes
function tilePicture () {
  return page.locator(':is(.photo-grid, .wall) .tile img').first().evaluate(async img => {
    const bytes = new Uint8Array(await (await fetch(img.src)).arrayBuffer())
    let hash = 0
    for (const b of bytes) {
      hash = (hash * 31 + b) % 1_000_000_007
    }
    return { width: img.naturalWidth, height: img.naturalHeight, hash }
  })
}

console.log('1. A video the browser cannot decode gets its poster from the server')
await page.goto(`${APP}/termine/${event.id}`)
await page.getByText('Noch keine Fotos.').waitFor({ timeout: 15_000 })
await page.locator('[data-test=video-input]').setInputFiles('/w/photos/clip-hevc.mp4')
await dialog(page).getByRole('button', { name: 'Hochladen' }).click()
await page.getByText('Video hochgeladen').waitFor({ timeout: 60_000 })
const [gallery] = await rest(page, `galleries?event_id=eq.${event.id}&select=id`)
const [video] = await rest(page, `gallery_photos?gallery_id=eq.${gallery.id}&select=id,width,height,duration,poster_at,path,thumbnail_path`)
check(video.poster_at === 0.5, 'the server cut the poster at half a second', `${video.poster_at}`)
check(video.width === 320 && video.height === 240 && Math.abs(video.duration - 3) < 0.2, 'and filled in size and length', `${video.width}x${video.height} ${video.duration}`)
await page.goto(`${APP}/fotos/${gallery.id}`)
await page.locator(':is(.photo-grid, .wall) .tile [data-test=video-badge]').first().waitFor({ timeout: 15_000 })
await page.waitForTimeout(800)
const before = await tilePicture()
check(before.width === 320 && before.height === 240, 'the tile shows a real frame, not the 16:9 placeholder', `${before.width}x${before.height}`)

console.log('2. Pick the cover on the timeline')
await page.locator(':is(.photo-grid, .wall) .tile').first().click()
await page.getByRole('button', { name: 'Details' }).click()
await dialog(page).getByRole('button', { name: 'Bearbeiten' }).click()
await dialog(page).getByText('Video bearbeiten').waitFor()
const picker = page.locator('[data-test=video-cover-picker]')
await page.waitForFunction(() => document.querySelector('[data-test=video-cover-preview]')?.naturalWidth > 0, null, { timeout: 20_000 })
check(true, 'the chosen frame shows large')
await page.waitForFunction(() => [...document.querySelectorAll('.cover__frame img')].filter(i => i.complete && i.naturalWidth > 0).length === 8, null, { timeout: 30_000 })
check(true, 'the timeline has eight frames')
const firstPreview = await picker.locator('[data-test=video-cover-preview]').getAttribute('src')
await picker.locator('.cover__frame').nth(6).click()
await page.waitForFunction(src => {
  const img = document.querySelector('[data-test=video-cover-preview]')
  return img && img.getAttribute('src') !== src && img.naturalWidth > 0
}, firstPreview, { timeout: 20_000 })
check(true, 'a frame of the timeline becomes the preview')
await shot(page, 'video-cover-picker')
await dialog(page).getByRole('button', { name: 'Speichern' }).click()
await page.locator('.v-snackbar').getByText('Gespeichert', { exact: true }).first().waitFor({ timeout: 30_000 })
const [after] = await rest(page, `gallery_photos?id=eq.${video.id}&select=poster_at`)
check(Math.abs(after.poster_at - 2.4) < 0.11, 'the cover is the chosen spot', `${after.poster_at}`)
await page.keyboard.press('Escape')
await page.reload()
await page.locator(':is(.photo-grid, .wall) .tile [data-test=video-badge]').first().waitFor({ timeout: 15_000 })
await page.waitForTimeout(800)
const changed = await tilePicture()
check(changed.hash !== before.hash, 'the gallery shows the new cover')

console.log('3. Only who may edit the video may change its cover')
{
  const other = await signIn(browser, accounts.other)
  let refused = ''
  try {
    await apiCall(other.page, 'POST', `/api/videos/${video.id}/poster`, { at: 1 })
  } catch (error) {
    refused = error.message
  }
  check(/: 403 /.test(refused), 'a parent can not', refused)
  const frame = await other.page.evaluate(async id => {
    const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
    const res = await fetch(`/api/videos/${id}/frame?at=1&size=160`, { headers: { authorization: `Bearer ${JSON.parse(localStorage.getItem(key)).access_token}` } })
    return { status: res.status, type: res.headers.get('content-type') }
  }, video.id)
  check(frame.status === 200 && frame.type === 'image/jpeg', 'but a member may see its frames', JSON.stringify(frame))
  await other.page.context().close()
}

await restWrite(page, 'DELETE', `gallery_photos?gallery_id=eq.${gallery.id}`)
await restWrite(page, 'DELETE', `galleries?id=eq.${gallery.id}`)
await restWrite(page, 'DELETE', `events?id=eq.${event.id}`)
check(errors.length === 0, 'no request errors', errors.join(' / '))
await browser.close()
finish()
