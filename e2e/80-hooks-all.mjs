// Hooks for everything (#63): the dialog offers all events of the catalog and no channel any more; a hook gives every recipient exactly
// one notification in the notification center (also when two hooks name the same person), nobody is told about their own action,
// "Test auslösen" reports who got one, and Mein Konto has a push and a mail switch per kind.
import { chromium } from 'playwright'
import { accounts, APP, check, dialog, finish, rest, restWrite, signIn } from './lib.mjs'

const browser = await chromium.launch()
const NOTE = 'e2e-80 Hinweis'
const TITLE = `E2E Hook 80 ${Date.now()}`

const { page: admin, errors } = await signIn(browser, accounts.admin)
const { page: stafue } = await signIn(browser, accounts.stafue)
const [org] = await rest(admin, 'organizations?select=id&limit=1')
const roles = await rest(admin, `roles?organization_id=eq.${org.id}&select=key,name`)
const stafueRole = roles.find(r => r.name === 'Stammesführung')
check(Boolean(stafueRole), 'the Stammesführung role exists')

// leftovers of an earlier run
await restWrite(admin, 'DELETE', `hooks?note=like.${encodeURIComponent('e2e-80*')}`)
await restWrite(stafue, 'DELETE', 'notifications?id=not.is.null')

console.log('1. The dialog offers every area and no channel')
{
  await admin.goto(`${APP}/verwaltung/benachrichtigungen`)
  await admin.getByRole('button', { name: 'Hook hinzufügen' }).click()
  const d = dialog(admin)
  await d.waitFor()
  check(await d.getByText('Aktion', { exact: true }).count() === 0, 'no choice between mail and push (the recipients decide)')
  await d.locator('.v-select').first().click()
  const options = admin.locator('.v-overlay--active .v-list-item')
  await options.first().waitFor()
  // the menu draws only the items in view (virtual scroll): read it while scrolling through
  const labels = new Set(await options.allInnerTexts())
  for (let i = 0; i < 10; i++) {
    await admin.locator('.v-overlay--active .v-list').evaluate(el => {
      el.scrollTop += 200
    })
    await admin.waitForTimeout(150)
    for (const l of await options.allInnerTexts()) {
      labels.add(l)
    }
  }
  for (const area of ['Fundsachen', 'Termine', 'Anmeldungen zu Terminen', 'Zugänge', 'Rundmails', 'Kassenbuch', 'Auslagen', 'Fotos', 'Mitglieder', 'Dokumente']) {
    check([...labels].some(l => l.includes(area)), `area "${area}" can be chosen`)
  }
  await admin.keyboard.press('Escape')
  await admin.keyboard.press('Escape')
}

console.log('2. Two hooks name the same person: one notification')
{
  const base = { organization_id: org.id, area: 'fundsachen', event: 'created', to_roles: [stafueRole.key] }
  await restWrite(admin, 'POST', 'hooks', { ...base, note: NOTE })
  await restWrite(admin, 'POST', 'hooks', { ...base, note: 'e2e-80 zweiter Hook', to_actor: true })
  const [item] = await restWrite(admin, 'POST', 'fundsachen', { organization_id: org.id, title: TITLE })
  let mine = []
  for (let i = 0; i < 30 && mine.length === 0; i++) {
    await stafue.waitForTimeout(500)
    mine = await rest(stafue, `notifications?title=like.${encodeURIComponent(`*${TITLE}*`)}&select=title,body,url,topic`)
  }
  check(mine.length === 1, 'the Stammesführung gets exactly one notification', JSON.stringify(mine))
  check(mine[0]?.title === `Neue Fundsache: ${TITLE}`, 'titled from the catalog')
  check(mine[0]?.url === `/fundsachen?id=${item.id}`, 'it opens the Fundsache')
  check(mine[0]?.topic === 'hook', 'with the hook icon')
  check((mine[0]?.body ?? '').includes(NOTE) && (mine[0]?.body ?? '').includes('zweiter Hook'), 'with the notes of both hooks')
  const own = await rest(admin, `notifications?title=like.${encodeURIComponent(`*${TITLE}*`)}&select=id`)
  check(own.length === 0, 'the one who created it is not told (even with "Wer es ausgelöst hat")')
  await restWrite(admin, 'DELETE', `fundsachen?id=eq.${item.id}`)
}

console.log('3. Test auslösen')
{
  await admin.goto(`${APP}/verwaltung/benachrichtigungen`)
  const row = admin.locator('tr', { hasText: 'Fundsachen' }).first()
  await row.waitFor()
  check(await admin.getByText('Aktion', { exact: true }).count() === 0, 'the table has no channel column')
  await row.getByRole('button', { name: 'Mehr' }).click()
  await admin.getByText('Test auslösen').click()
  await admin.getByText(/Benachrichtigung bekommen/).first().waitFor({ timeout: 15_000 })
  check(true, 'the test reports who got a notification')
}

console.log('4. Mein Konto: push and mail per kind')
{
  await stafue.goto(`${APP}/konto`)
  await stafue.locator('tr[data-kind="hooks"]').waitFor()
  check(await stafue.locator('tr[data-kind]').count() === 5, 'five kinds of notifications')
  check(await stafue.locator('tr[data-kind="hooks"] [data-channel="mail"]').count() === 1, 'each with a mail switch')
  for (const kind of ['tasks', 'personal', 'hooks', 'feed', 'announcement']) {
    check(await stafue.locator(`tr[data-kind="${kind}"] [data-channel="mail"] input`).isChecked() === false, `${kind}: mails are off by default (#69)`)
  }
}

await restWrite(admin, 'DELETE', `hooks?note=like.${encodeURIComponent('e2e-80*')}`)
await restWrite(stafue, 'DELETE', 'notifications?id=not.is.null')
check(errors.length === 0, 'no request errors', errors.join(' / '))
await browser.close()
finish()
