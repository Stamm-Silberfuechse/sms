// Where the files live (#110): the tab "Speicher" under Organisation, connection test, and a move to an S3 server and back with the files
// still readable. The move needs a stand-in S3 server on the stack's network (started by hand, see below); without it only the tab and the
// failing connection test are checked.
//
//   (and for the Nextcloud part: docker run -d --name sms-e2e-dav --network sms-dev_default -v /tmp/sms-e2e-dav:/data rclone/rclone:1.75.1 serve webdav /data --addr :8080 --baseurl /remote.php/dav/files/e2e --user e2e --pass e2e-pass-e2e)
//   docker run -d --name sms-e2e-s3 --network sms-dev_default -v /tmp/sms-e2e-s3:/data rclone/rclone:1.75.1 \
//     serve s3 /data --addr :9000 --auth-key AKIAE2E0000000,e2e-secret-e2e-secret-0000
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page, errors } = await signIn(browser, accounts.admin)

// since #243 only a platform administrator (a superuser in Authentik) may change the storage; the e2e accounts are none, so an
// org.admin sees the explanation and the API refuses. The move itself can only be run by hand with a platform administrator's login.
await page.goto(`${APP}/verwaltung/organisation?tab=storage`)
await page.locator('[data-test=storage-denied], :text("Alle Dateien (Fotos, Profilbilder, Anhänge) liegen hier")').first().waitFor({ timeout: 15_000 })
if (await page.locator('[data-test=storage-denied]').count() > 0) {
  check(true, 'an administrator of the organization without the platform right only sees the explanation (#243)')
  await shot(page, 'storage-denied')
  await browser.close()
  finish()
}

/** moves the files back to this server (also cleans up after an interrupted run) */
async function backToServer () {
  await page.goto(`${APP}/verwaltung/organisation?tab=storage`)
  await page.getByRole('button', { name: 'Speicher wechseln' }).click()
  await dialog(page).getByLabel('Dieser Server').check()
  await dialog(page).getByRole('button', { name: 'Verbindung testen' }).click()
  await dialog(page).getByText('Verbindung in Ordnung').waitFor({ timeout: 30_000 })
  await dialog(page).getByRole('button', { name: 'Umzug starten' }).click()
  await page.locator('[data-test=storage-move]').getByRole('button', { name: 'Prüfen und umschalten' }).waitFor({ timeout: 120_000 })
  await page.locator('[data-test=storage-move]').getByRole('button', { name: 'Prüfen und umschalten' }).click()
  await page.getByText('Die Dateien liegen jetzt im neuen Speicher.').waitFor({ timeout: 120_000 })
}

await page.goto(`${APP}/verwaltung/organisation?tab=storage`)
await page.getByText('Alle Dateien (Fotos, Profilbilder, Anhänge) liegen hier').waitFor({ timeout: 15_000 })
if ((await page.locator('.v-card-item:has-text("Verbindung testen")').innerText()).includes('S3-Speicher')) {
  await backToServer()
}

console.log('1. The tab Speicher')
await page.goto(`${APP}/verwaltung/organisation?tab=storage`)
await page.getByText('Alle Dateien (Fotos, Profilbilder, Anhänge) liegen hier').waitFor({ timeout: 15_000 })
check(await page.getByRole('heading', { name: 'Dieser Server' }).count() + await page.locator('.v-card-item-title, .v-card-title').filter({ hasText: 'Dieser Server' }).count() > 0, 'the current storage is "Dieser Server"')
await page.getByRole('button', { name: 'Verbindung testen' }).click()
await page.getByText('Verbindung in Ordnung').waitFor({ timeout: 30_000 })
check(true, 'its connection test passes')
await shot(page, 'storage-tab')

console.log('2. A wrong server is refused with a reason')
await page.getByRole('button', { name: 'Speicher wechseln' }).click()
const d = dialog(page)
await d.getByLabel('Adresse des S3-Servers').fill('http://sms-no-such-server:9000')
await d.getByLabel('Bucket (optional mit Ordner)').fill('nirgends')
await d.getByLabel('Zugangsschlüssel (Access Key)').fill('AKIAXXXXXXXXXXXX')
await d.getByLabel('Geheimer Schlüssel (Secret Key)').fill('nothing-secret-nothing-secret')
await d.getByRole('button', { name: 'Verbindung testen' }).click()
await d.locator('[data-test=wizard-test]').waitFor({ timeout: 30_000 })
check(await d.getByRole('button', { name: 'Umzug starten' }).isDisabled(), 'the move cannot be started without a working connection')
await shot(page, 'storage-test-failed')

console.log('3. Move to an S3 server and back')
await d.getByLabel('Adresse des S3-Servers').fill('http://sms-e2e-s3:9000')
await d.getByLabel('Bucket (optional mit Ordner)').fill('e2e-bucket/sms')
await d.getByLabel('Zugangsschlüssel (Access Key)').fill('AKIAE2E0000000')
await d.getByLabel('Geheimer Schlüssel (Secret Key)').fill('e2e-secret-e2e-secret-0000')
await d.locator('[data-test=wizard-test]').evaluate(el => el.remove()).catch(() => {})
await d.getByRole('button', { name: 'Verbindung testen' }).click()
await page.waitForTimeout(500)
const verdict = await d.locator('[data-test=wizard-test]').innerText({ timeout: 30_000 })
if (verdict.includes('Verbindung in Ordnung')) {
  await d.getByRole('button', { name: 'Umzug starten' }).click()
  const move = page.locator('[data-test=storage-move]')
  await move.waitFor({ timeout: 15_000 })
  await move.getByRole('button', { name: 'Prüfen und umschalten' }).waitFor({ timeout: 120_000 })
  check(true, 'everything is copied, switching is offered')
  await shot(page, 'storage-move-copied')
  await move.getByRole('button', { name: 'Prüfen und umschalten' }).click()
  await page.getByText('Die Dateien liegen jetzt im neuen Speicher.').waitFor({ timeout: 120_000 })
  await page.locator('.v-card-title, .v-card-item-title').filter({ hasText: 'S3-Speicher' }).first().waitFor({ timeout: 15_000 })
  check(true, 'the new storage is S3')

  // the files can still be read through the app
  await page.goto(`${APP}/verwaltung/dateien`)
  await page.getByText('Speicher insgesamt').waitFor({ timeout: 15_000 })
  const tree = page.locator('.v-treeview')
  await tree.locator('.v-list-item:has-text("Fotos")').first().locator('.v-btn').first().click()
  await page.waitForTimeout(1500)
  const folders = await tree.locator('.v-list-item').allInnerTexts()
  await tree.locator('.v-list-item').nth(folders.findIndex(t => t.trim().startsWith('Fotos')) + 1).click()
  await page.locator('.media-row img').first().waitFor({ timeout: 20_000 })
  await page.waitForTimeout(1500)
  const loaded = await page.locator('.media-row img').first().evaluate(img => img.complete && img.naturalWidth > 0)
  check(loaded, 'a photo loads from the new storage')

  await backToServer()
  check(true, 'and back on this server')
} else {
  console.log('  (no stand-in S3 server "sms-e2e-s3" running: the move is not tested)', verdict)
  await d.getByRole('button', { name: 'Abbrechen' }).click()
}

console.log('4. Nextcloud (WebDAV) and back')
{
  await page.goto(`${APP}/verwaltung/organisation?tab=storage`)
  await page.getByRole('button', { name: 'Speicher wechseln' }).click()
  const w = dialog(page)
  await w.getByLabel('Nextcloud (WebDAV)').check()
  await w.locator('.v-select:has(label:text("Art des Servers")) .v-field').click()
  await page.getByRole('option', { name: 'Anderer WebDAV-Server' }).click()
  await w.getByLabel('WebDAV-Adresse').fill('http://sms-e2e-dav:8080/remote.php/dav/files/e2e/')
  await w.getByLabel('Benutzername').fill('e2e')
  await w.getByLabel('Passwort').fill('e2e-pass-e2e')
  await w.getByLabel('Ordner in Nextcloud (optional)').fill('SMS-Dateien')
  await w.getByRole('button', { name: 'Verbindung testen' }).click()
  const result = await w.locator('[data-test=wizard-test]').innerText({ timeout: 30_000 })
  if (result.includes('Verbindung in Ordnung')) {
    await w.getByRole('button', { name: 'Umzug starten' }).click()
    await page.locator('[data-test=storage-move]').getByRole('button', { name: 'Prüfen und umschalten' }).waitFor({ timeout: 120_000 })
    await page.locator('[data-test=storage-move]').getByRole('button', { name: 'Prüfen und umschalten' }).click()
    await page.getByText('Die Dateien liegen jetzt im neuen Speicher.').waitFor({ timeout: 120_000 })
    await page.locator('.v-card-title, .v-card-item-title').filter({ hasText: 'Nextcloud (WebDAV)' }).first().waitFor({ timeout: 15_000 })
    check(true, 'the files live in Nextcloud (WebDAV)')
    await backToServer()
    check(true, 'and back on this server')
  } else {
    console.log('  (no stand-in WebDAV server "sms-e2e-dav" running: not tested)', result)
    await w.getByRole('button', { name: 'Abbrechen' }).click()
  }
}

check(errors.length === 0, 'no request errors', errors.filter(e => !/\/api\/admin\/storage\/target\/(?:test|move)/.test(e)).join(' / '))
await browser.close()
finish()
