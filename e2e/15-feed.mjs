// Live feed: switched on in the event dialog, posts with photos and videos (#71) by the Stammesführung, read and liked by the family
// of a child in the event's group (subscribed automatically), invisible to everybody else.
import fs from 'node:fs'
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'
import { CLIP_MP4 } from './video-clip.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)
const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')
const [kid] = await rest(page, 'persons?external_ref=eq.person-h1-c1&select=id,group_memberships(group_id)')

fs.mkdirSync('/w/photos', { recursive: true })
for (const [i, color] of ['#37474f', '#bf360c'].entries()) {
  const b64 = await page.evaluate(([color, i]) => {
    const c = document.createElement('canvas')
    c.width = 1200
    c.height = 800
    const x = c.getContext('2d')
    x.fillStyle = color
    x.fillRect(0, 0, 1200, 800)
    x.fillStyle = '#fff'
    x.fillRect(100 + i * 300, 200, 300, 300)
    return c.toDataURL('image/jpeg', 0.85).split(',', 2)[1]
  }, [color, i])
  fs.writeFileSync(`/w/photos/feed${i + 1}.jpg`, Buffer.from(b64, 'base64'))
}
fs.writeFileSync('/w/photos/feed-clip.mp4', Buffer.from(CLIP_MP4, 'base64'))
const [event] = await restWrite(page, 'POST', 'events', {
  organization_id: org.id, title: 'E2E Großfahrt', starts_at: new Date(Date.now() - 864e5).toISOString(), ends_at: new Date(Date.now() + 3 * 864e5).toISOString(),
})
await restWrite(page, 'POST', 'event_groups', { organization_id: org.id, event_id: event.id, group_id: kid.group_memberships[0].group_id })

console.log('1. Switch the feed on')
await page.goto(`${APP}/termine/${event.id}`)
await page.getByRole('button', { name: 'Bearbeiten' }).click()
let d = dialog(page)
await d.getByText('Live-Feed für Eltern und Mitglieder').click()
await d.getByRole('button', { name: 'Speichern' }).click()
await page.locator('[data-test=live-card]').waitFor({ timeout: 15_000 })
check((await rest(page, `events?id=eq.${event.id}&select=feed_enabled`))[0].feed_enabled === true, 'the feed is on, the event page shows the "Live" card')

console.log('2. A post with two photos')
await page.getByRole('link', { name: 'Zum Feed' }).click()
await page.getByLabel('Was ist heute passiert?').waitFor({ timeout: 15_000 })
await page.getByLabel('Was ist heute passiert?').fill('Angekommen am Lagerplatz! https://example.org/karte')
await page.locator('input[type=file][accept="image/*"]').setInputFiles(['/w/photos/feed1.jpg', '/w/photos/feed2.jpg'])
await page.getByRole('button', { name: 'Posten' }).click()
await page.locator('[data-test=feed-post]').first().waitFor({ timeout: 60_000 })
await page.locator('.post__photo img').nth(1).waitFor({ timeout: 30_000 })
check(await page.locator('.post__photos--pair .post__photo').count() === 2, 'the post shows its two photos side by side')
check(await page.locator('.post__text a[href="https://example.org/karte"]').count() === 1, 'and the link is clickable')
const [gallery] = await rest(page, `galleries?event_id=eq.${event.id}&select=id`)
const attached = await rest(page, `gallery_photos?gallery_id=eq.${gallery.id}&select=id,post_id`)
check(attached.length === 2 && attached.every(p => p.post_id), 'the photos are in the event\'s gallery and belong to the post')
await shot(page, 'feed-writer')

console.log('2b. A post with a video (#71)')
{
  await page.getByLabel('Was ist heute passiert?').fill('Das Lagerfeuer als Video')
  await page.locator('[data-test=feed-video-input]').setInputFiles('/w/photos/feed-clip.mp4')
  await page.locator('.chosen__item video').waitFor()
  check(true, 'the chosen video shows in the composer')
  await page.getByRole('button', { name: 'Posten' }).click()
  const badge = page.locator('[data-test=feed-post]').filter({ hasText: 'Das Lagerfeuer als Video' }).locator('[data-test=feed-video-badge]')
  await badge.waitFor({ timeout: 60_000 })
  check((await badge.innerText()).includes('0:02'), 'the post shows the video with a play sign and its length')
  await badge.locator('xpath=..').click()
  await page.waitForFunction(() => document.querySelector('[data-test=lightbox-video]')?.readyState >= 1, null, { timeout: 20_000 })
  check(true, 'it plays in the large view')
  await page.keyboard.press('Escape')
  const videos = await rest(page, `gallery_photos?gallery_id=eq.${gallery.id}&kind=eq.video&select=id,post_id`)
  check(videos.length === 1 && !!videos[0].post_id, 'the video is in the event\'s gallery and belongs to the post')
  // the rest of this spec reads one post
  await restWrite(page, 'DELETE', `event_posts?id=eq.${videos[0].post_id}`)
  await restWrite(page, 'DELETE', `gallery_photos?id=eq.${videos[0].id}`)
  await page.reload()
  await page.locator('[data-test=feed-post]').first().waitFor({ timeout: 15_000 })
}

console.log('3. The family reads and likes')
{
  const parent = await signIn(browser, accounts.parent)
  await parent.page.goto(`${APP}/`)
  await parent.page.locator('[data-test=home-live]').waitFor({ timeout: 15_000 })
  check(true, 'the home page lists the running trip')
  await parent.page.goto(`${APP}/termine/${event.id}`)
  await parent.page.locator('[data-test=live-card]').waitFor({ timeout: 15_000 })
  check(await parent.page.getByRole('link', { name: 'Beitrag schreiben' }).count() === 0, 'the parent gets the card, without a write button')
  await parent.page.getByRole('link', { name: 'Zum Feed' }).click()
  await parent.page.locator('[data-test=feed-post]').first().waitFor({ timeout: 15_000 })
  check(await parent.page.getByLabel('Was ist heute passiert?').count() === 0, 'no composer for the parent')
  await parent.page.locator('.mdi-bell-ring-outline').waitFor({ timeout: 10_000 }).catch(() => {})
  check(await parent.page.locator('.mdi-bell-ring-outline').count() > 0, 'notifications are on (subscribed automatically)')
  await parent.page.getByRole('button', { name: 'Gefällt mir', exact: true }).click()
  await parent.page.getByRole('button', { name: 'Gefällt mir nicht mehr' }).waitFor({ timeout: 10_000 })
  // the button flips at once; the row and the count follow from the server
  let likes = []
  let count = 0
  for (let i = 0; i < 20 && !(likes.length === 1 && count === 1); i++) {
    await parent.page.waitForTimeout(250)
    likes = await rest(parent.page, `post_likes?select=post_id,post:event_posts!inner(event_id)&post.event_id=eq.${event.id}`)
    count = (await rest(parent.page, `event_posts?event_id=eq.${event.id}&select=like_count`))[0].like_count
  }
  check(likes.length === 1 && count === 1, 'liked: the count is 1', `${likes.length} like(s), count ${count}`)
  const subs = await rest(parent.page, `feed_subscriptions?event_id=eq.${event.id}&select=event_id`)
  check(subs.length === 1, 'the subscription row exists')
  await shot(parent.page, 'feed-parent')
  await parent.page.goto(`${APP}/kalender`)
  await parent.page.locator('[data-test=event-table] tbody tr:has(a)', { hasText: 'E2E Großfahrt' }).getByText('Live', { exact: true }).waitFor({ timeout: 15_000 })
  check(true, 'the calendar table marks the running trip as live')
  check(parent.errors.length === 0, 'no request errors (parent)', parent.errors.join('; '))
  await parent.page.context().close()
}

console.log('4. Pin and edit')
await page.getByRole('button', { name: 'Beitrag verwalten' }).click()
await page.locator('.v-overlay--active .v-list-item', { hasText: 'Anheften' }).click()
await page.locator('.post--pinned').waitFor({ timeout: 10_000 })
await page.getByRole('button', { name: 'Beitrag verwalten' }).click()
await page.locator('.v-overlay--active .v-list-item', { hasText: 'Bearbeiten' }).click()
d = dialog(page)
await d.getByLabel('Text').fill('Angekommen und Zelte stehen!')
await d.getByRole('button', { name: 'Speichern' }).click()
await page.getByText('Angekommen und Zelte stehen!').waitFor({ timeout: 10_000 })
check(await page.getByText('bearbeitet').count() > 0, 'pinned and edited by a writer')

console.log('5. Everybody else sees nothing')
{
  const other = await signIn(browser, accounts.other)
  await other.page.goto(`${APP}/termine/${event.id}`)
  // since #27 the event itself is invisible to somebody outside its groups
  await other.page.getByText('Diesen Termin gibt es nicht').waitFor({ timeout: 15_000 })
  await other.page.waitForTimeout(1500)
  check(await other.page.locator('[data-test=live-card]').count() === 0, 'no "Live" card on the event page')
  check((await rest(other.page, `event_posts?event_id=eq.${event.id}&select=id`)).length === 0, 'the posts are not readable')
  check((await restWrite(other.page, 'POST', 'rpc/my_feeds', {})).length === 0, 'my_feeds is empty')
  await other.page.goto(`${APP}/termine/${event.id}/feed`)
  await other.page.waitForURL(`**/termine/${event.id}`, { timeout: 15_000 })
  check(true, 'the feed address sends them back to the event')
  await other.page.goto(`${APP}/`)
  await other.page.getByText('Willkommen beim').waitFor()
  check(await other.page.locator('[data-test=home-live]').count() === 0, 'nothing on their home page either')
  check(other.errors.length === 0, 'no request errors (other)', other.errors.join('; '))
  await other.page.context().close()
}
check(errors.length === 0, 'no request errors', errors.join('; '))

await browser.close()
finish()
