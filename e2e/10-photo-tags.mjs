// People on photos: tagging page (box + person, nobody, search), the automatic decision about
// publishing from the members' photo consent (also after the consent changes), the member page's
// photos, and the installation info for the administration only.
import fs from 'node:fs'
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.stafue)
const [org] = await rest(page, 'organizations?select=id&slug=eq.silberfuechse')
const [kid] = await rest(page, 'persons?external_ref=eq.person-h1-c1&select=id,first_name,last_name,photo_consent,group_memberships(group_id)')
const persons = await page.evaluate(async orgId => {
  const cfg = await (await fetch('/config.json')).json()
  const key = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'))
  const token = JSON.parse(localStorage.getItem(key)).access_token
  const res = await fetch('/rest/v1/rpc/taggable_persons', {
    method: 'POST', headers: { 'apikey': cfg.supabase.anonKey, 'authorization': `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ org: orgId }),
  })
  return res.json()
}, org.id)
const allowed = persons.find(p => p.photo_consent && p.id !== kid.id)
check(!kid.photo_consent && !!allowed, 'test people: the child without, someone else with photo consent', allowed?.first_name)

console.log('1. Photos of an event')
let gallery
{
  fs.mkdirSync('/w/photos', { recursive: true })
  for (const [i, color] of ['#5d4037', '#00695c', '#283593'].entries()) {
    const b64 = await page.evaluate(([color, i]) => {
      const c = document.createElement('canvas')
      c.width = 1600
      c.height = 1067
      const x = c.getContext('2d')
      x.fillStyle = color
      x.fillRect(0, 0, 1600, 1067)
      x.fillStyle = '#ffe0b2'
      x.beginPath()
      x.arc(500 + i * 200, 450, 120, 0, Math.PI * 2)
      x.fill()
      return c.toDataURL('image/jpeg', 0.85).split(',', 2)[1]
    }, [color, i])
    fs.writeFileSync(`/w/photos/tag${i + 1}.jpg`, Buffer.from(b64, 'base64'))
  }
  const [event] = await restWrite(page, 'POST', 'events', {
    organization_id: org.id, title: 'E2E Fotoshooting', starts_at: new Date(Date.now() - 864e5).toISOString(),
  })
  await restWrite(page, 'POST', 'event_groups', { organization_id: org.id, event_id: event.id, group_id: kid.group_memberships[0].group_id })
  await page.goto(`${APP}/termine/${event.id}`)
  await page.getByText('Noch keine Fotos.').waitFor({ timeout: 15_000 })
  await page.locator('input[type=file][accept="image/*"]').setInputFiles(['/w/photos/tag1.jpg', '/w/photos/tag2.jpg', '/w/photos/tag3.jpg'])
  await dialog(page).getByRole('button', { name: 'Hochladen' }).click()
  await page.getByText('3 Fotos hochgeladen').waitFor({ timeout: 60_000 })
  ;[gallery] = await rest(page, `galleries?event_id=eq.${event.id}&select=id,public_slug`)
}

console.log('2. Tagging')
{
  await page.goto(`${APP}/fotos/${gallery.id}`)
  await page.getByRole('link', { name: /Personen markieren/ }).click()
  await page.locator('.face-canvas__surface').waitFor({ timeout: 15_000 })
  check(await page.getByText('3 von 3 offen').count() === 1, 'all three photos still open')
  await page.waitForTimeout(800)

  // photo 1: a box around the child's face, picked from the event's people
  const box = await page.locator('.face-canvas__surface').boundingBox()
  await page.mouse.move(box.x + box.width * 0.24, box.y + box.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.55, { steps: 6 })
  await page.mouse.up()
  await page.getByText('Wer ist im Rahmen?').waitFor()
  await page.locator(`.v-chip:has-text("${kid.first_name} ${kid.last_name.slice(0, 1)}.")`).click()
  await page.locator('.face-box__label', { hasText: kid.first_name }).waitFor({ timeout: 10_000 })
  await page.getByText(`Nicht öffentlich: ${kid.first_name} hat keine Fotoerlaubnis`).waitFor({ timeout: 10_000 })
  check(true, 'the box is labeled; the photo is blocked because of the missing consent')
  check((await page.locator('[data-test=use-website]').innerText()).includes('nicht erlaubt')
    && (await page.locator('[data-test=use-print]').innerText()).includes('nicht erlaubt'), 'every use is shown as not allowed for him', 'website/print')
  await shot(page, 'tag-blocked')
  await page.keyboard.press('Enter')

  // photo 2: nobody recognizable (key N)
  await page.getByText('Noch niemand markiert.').waitFor({ timeout: 10_000 })
  await page.keyboard.press('n')

  // photo 3: someone with consent, found by search, without a box
  await page.getByText('2 von 3 offen').or(page.getByText('1 von 3 offen')).first().waitFor({ timeout: 10_000 })
  await page.keyboard.press('/')
  await page.keyboard.type(`${allowed.first_name} ${allowed.last_name}`)
  await page.locator('.v-overlay--active .v-list-item').first().click()
  await page.getByText('· ohne Rahmen').waitFor({ timeout: 10_000 })
  await page.getByRole('button', { name: /Fertig – nächstes Foto/ }).click()
  await page.getByText('Alle markiert').waitFor({ timeout: 10_000 })
  check(true, 'all three tagged')
  await shot(page, 'tag-done')
  const statuses = (await rest(page, `gallery_photos?gallery_id=eq.${gallery.id}&select=faces_status&order=taken_at`)).map(p => p.faces_status).toSorted()
  check(statuses.join(',') === 'consented,none,unconsented', 'derived: one blocked, one without people, one with consent', statuses.join(','))
}

console.log('3. Publishing follows the consent')
const publicCount = () => page.evaluate(async slug => (await (await fetch(`/api/public/galleries/${slug}`, { cache: 'no-store' })).json()).photos.length, gallery.public_slug)
{
  await restWrite(page, 'PATCH', `gallery_photos?gallery_id=eq.${gallery.id}`, { review: 'approved' })
  await restWrite(page, 'PATCH', `galleries?id=eq.${gallery.id}`, { published: true })
  check(await publicCount() === 2, 'published gallery: the two photos without anyone lacking consent')
  await page.goto(`${APP}/fotos/${gallery.id}`)
  await page.locator('.tile .status .mdi-earth-off').waitFor({ timeout: 15_000 })
  check(await page.locator('.tile .status .mdi-earth-off').count() === 1 && await page.locator('.tile .status .mdi-earth').count() === 2,
    'the grid shows which photos are public')
  await shot(page, 'gallery-public-badges')

  await restWrite(page, 'PATCH', `persons?id=eq.${kid.id}`, { photo_consent: true })
  check(await publicCount() === 3, 'consent given: her photo is public at once')
  await restWrite(page, 'PATCH', `persons?id=eq.${kid.id}`, { photo_consent: false })
  check(await publicCount() === 2, 'consent withdrawn: private again at once')
}

console.log('4. The member page lists her photos')
{
  await page.goto(`${APP}/mitglieder/${kid.id}`)
  await page.getByText(`Fotos mit ${kid.first_name} (1)`).waitFor({ timeout: 15_000 })
  check(await page.getByText('Keine Fotoerlaubnis: Fotos, auf denen').count() === 1, 'and what the missing consent means')
  await page.getByRole('link', { name: '1 Foto', exact: true }).click()
  await page.getByText('Auf noch keinem Foto markiert.').waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {})
  await page.getByText('E2E Fotoshooting').first().waitFor({ timeout: 15_000 })
  check(await page.getByText(`Fotos von ${kid.first_name}`).count() > 0 && await page.getByText('1 Foto aus 1 Galerie').count() === 1,
    'the chip leads to her photo page, grouped by gallery')
  await page.locator('.photo-grid .tile').first().click()
  await page.locator('.zoomable img').waitFor({ timeout: 10_000 })
  check(true, 'a photo opens in the lightbox')
  await page.keyboard.press('Escape')
  await shot(page, 'member-photos')
}

console.log('5. Who sees what')
{
  const fr = await signIn(browser, accounts.fr)
  await fr.page.goto(`${APP}/fotos/${gallery.id}`)
  await fr.page.getByRole('link', { name: /Personen markieren/ }).waitFor({ timeout: 15_000 })
  check(true, 'the Führungsrunde tags too')
  await fr.page.goto(APP + '/einstellungen')
  await fr.page.getByText('Darstellung').waitFor()
  check(await fr.page.getByText('Über diese Installation').count() === 0, 'installation info: not for the Führungsrunde')

  const parent = await signIn(browser, accounts.parent)
  await parent.page.goto(`${APP}/fotos/${gallery.id}`)
  await parent.page.locator(':is(.photo-grid, .wall) .tile').first().waitFor({ timeout: 15_000 })
  check(await parent.page.getByRole('link', { name: /Personen markieren/ }).count() === 0 && await parent.page.locator('.tile .status').count() === 0,
    'parents neither tag nor see the status')
  await parent.page.goto(APP + '/einstellungen')
  await parent.page.getByText('Darstellung').waitFor()
  check(await parent.page.getByText('Über diese Installation').count() === 0, 'nor the installation info')
  // the family's own photo page: the parent sees the tags of the child and may change the consent
  await parent.page.goto(`${APP}/mitglieder/${kid.id}`)
  await parent.page.getByRole('link', { name: '1 Foto', exact: true }).click()
  await parent.page.getByText('Keine Fotoerlaubnis: Fotos mit').waitFor({ timeout: 15_000 })
  check(true, 'the parent sees the child\'s photo page with the missing consent')
  const before = await publicCount()
  // only print: the website stays closed, the photo stays private
  await parent.page.locator('[data-test=consent-edit]').click()
  await dialog(parent.page).locator('[data-test=consent-print] input').check()
  await dialog(parent.page).locator('[data-test=consent-save]').click()
  await parent.page.getByText('Fotoerlaubnis erteilt für: Print').waitFor({ timeout: 15_000 })
  check(await publicCount() === before, 'consent for print only does not publish on the website')
  await parent.page.locator('[data-test=consent-edit]').click()
  await dialog(parent.page).locator('[data-test=consent-website] input').check()
  await dialog(parent.page).locator('[data-test=consent-save]').click()
  await parent.page.getByText('Fotoerlaubnis erteilt für: Website, Print').waitFor({ timeout: 15_000 })
  check(await publicCount() === before + 1, 'giving website consent on the page publishes her photo at once')
  await parent.page.locator('[data-test=consent-edit]').click()
  await dialog(parent.page).locator('[data-test=consent-website] input').uncheck()
  await dialog(parent.page).locator('[data-test=consent-print] input').uncheck()
  await dialog(parent.page).locator('[data-test=consent-save]').click()
  await dialog(parent.page).getByRole('button', { name: 'Zurückziehen' }).click()
  await parent.page.getByText('Keine Fotoerlaubnis: Fotos mit').waitFor({ timeout: 15_000 })
  check(await publicCount() === before, 'withdrawing makes it private again')
  check(fr.errors.length + parent.errors.length === 0, 'no request errors (others)', [...fr.errors, ...parent.errors].join(' / '))
}

check(errors.length === 0, 'no request errors', errors.join(' / '))
await browser.close()
finish()
