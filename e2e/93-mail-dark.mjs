// Mailvorlagen: heller und dunkler Modus (#114). The built-in template has a dark mode; the template editor's preview switches between
// light and dark (the iframe's color-scheme drives prefers-color-scheme inside), and in dark the card is dark, the text light and
// links use the dark main color. Works with the SMS itself in light and in dark.
import { chromium } from 'playwright'
import { accounts, APP, check, finish, shot, signIn } from './lib.mjs'

const browser = await chromium.launch()
for (const appScheme of ['light', 'dark']) {
  const { page, errors } = await signIn(browser, accounts.admin, { width: 1400, height: 1000 })
  await page.emulateMedia({ colorScheme: appScheme })
  await page.goto(`${APP}/verwaltung/mailvorlagen/neu`)
  const iframe = page.locator('iframe[title=Vorschau]')
  await iframe.waitFor({ timeout: 15_000 })
  const frame = page.frameLocator('iframe[title=Vorschau]')
  await frame.locator('.sms-card').waitFor({ timeout: 15_000 })
  const colors = () => frame.locator('.sms-card').evaluate(card => ({
    card: getComputedStyle(card).backgroundColor,
    text: getComputedStyle(card.querySelector('p') ?? card).color,
    link: card.querySelector('a') ? getComputedStyle(card.querySelector('a')).color : null,
  }))

  // the preview rewrites the dark rules' media query; wait until the iframe has the new document
  async function switchTo (button, query) {
    await page.locator('[data-test=mail-scheme]').getByRole('button', { name: button }).click()
    await page.waitForFunction(q => {
      const f = document.querySelector('iframe[title=Vorschau]')
      return f?.srcdoc.includes(`(${q})`)
    }, query, { timeout: 15_000 })
    await frame.locator('.sms-card').waitFor({ timeout: 15_000 })
    await page.waitForTimeout(300)
  }

  const light = await colors()
  check(light.card === 'rgb(255, 255, 255)', `SMS ${appScheme}: the preview starts light`, JSON.stringify(light))

  await switchTo('Dunkel', 'min-width: 0px')
  const dark = await colors()
  check(dark.card === 'rgb(30, 30, 30)', `SMS ${appScheme}: dark: the card is dark`, JSON.stringify(dark))
  check(dark.text === 'rgb(230, 230, 230)', `SMS ${appScheme}: dark: the text is light`)
  check(dark.link !== null && dark.link !== light.link, `SMS ${appScheme}: dark: links use the dark main color`, `${light.link} → ${dark.link}`)
  // the head keeps the organization's main color (the same as the links in light)
  const head = await frame.locator('div:text-is("Stamm Silberfüchse")').first().evaluate(e => {
    let el = e
    while (el && getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)') {
      el = el.parentElement
    }
    return el ? getComputedStyle(el).backgroundColor : null
  })
  check(head === light.link, `SMS ${appScheme}: dark: the head keeps the main color`, `${head}`)
  await shot(page, `93-mail-dark-${appScheme}`)

  await switchTo('Hell', 'max-width: 0px')
  check((await colors()).card === 'rgb(255, 255, 255)', `SMS ${appScheme}: back to light`)
  check(errors.length === 0, `SMS ${appScheme}: no request errors`, errors.join(' / '))
  await page.context().close()
}
await browser.close()
finish()
