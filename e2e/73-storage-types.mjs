// Dateitypen im Storage (#227): SVG/HTML werden nicht angenommen, Bilder und PDFs schon. Was angelegt wird, wird wieder gelöscht.
import { chromium } from 'playwright'
import { accessToken, accounts, check, finish, rest, signIn } from './lib.mjs'

const browser = await chromium.launch()
const { page } = await signIn(browser, accounts.admin)
const org = (await rest(page, 'organizations?select=id'))[0].id
const [person] = await rest(page, 'persons?select=id&limit=1')
const token = await accessToken(page)

function upload (bucket, path, type, body) {
  return page.evaluate(async ([token, bucket, path, type, body]) => {
    const cfg = await (await fetch('/config.json')).json()
    const res = await fetch(`/storage/v1/object/${bucket}/${path}`, { method: 'POST', headers: { 'apikey': cfg.supabase.anonKey, 'authorization': `Bearer ${token}`, 'content-type': type }, body })
    return res.status
  }, [token, bucket, path, type, body])
}
function remove (bucket, path) {
  return page.evaluate(async ([token, bucket, path]) => {
    const cfg = await (await fetch('/config.json')).json()
    await fetch(`/storage/v1/object/${bucket}/${path}`, { method: 'DELETE', headers: { apikey: cfg.supabase.anonKey, authorization: `Bearer ${token}` } })
  }, [token, bucket, path])
}

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
const dir = `${org}/${person.id}`

console.log('1. Avatars take images only')
check(await upload('avatars', `${dir}/e2e-x.svg`, 'image/svg+xml', SVG) >= 400, 'x.svg as image/svg+xml is refused')
check(await upload('avatars', `${dir}/e2e-y.svg`, 'image/jpeg', SVG) >= 400, 'x.svg disguised as image/jpeg is refused (extension)')
check(await upload('avatars', `${dir}/e2e-z.jpg`, 'image/svg+xml', SVG) >= 400, 'a .jpg with the SVG type is refused (type)')
const ok = await upload('avatars', `${dir}/e2e-ok.png`, 'image/png', 'x')
check(ok < 300, 'a png is accepted', `${ok}`)
await remove('avatars', `${dir}/e2e-ok.png`)

console.log('2. Attachments')
const ev = `${org}/00000000-0000-4000-8000-0000000000e2`
check(await upload('events', `${ev}/e2e-a.html`, 'text/html', '<script>1</script>') >= 400, 'an html attachment is refused')
const pdf = await upload('events', `${ev}/e2e-a.pdf`, 'application/pdf', '%PDF-1.4')
check(pdf < 300, 'a pdf attachment is accepted', `${pdf}`)
await remove('events', `${ev}/e2e-a.pdf`)

await page.context().close()
await browser.close()
finish()
