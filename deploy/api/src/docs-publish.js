// Publishing the documentation from the app (#97). The image carries the handbook of its own version, built at image build time
// (Dockerfile stage "handbook": Material for MkDocs, docs/mkdocs.yml); publishing copies it together with the filled-in imprint and
// privacy notice (legal.js) into a new folder and switches the web server over in one step:
//
//     <out>/builds/<UTC time>/   one complete site each; the newest three are kept for a quick switch back
//     <out>/current -> builds/<UTC time>    what the web server serves (Caddy: root /srv/sms-docs/current)
//
// deploy/build-docs.sh writes the same layout by hand.
import fs from 'node:fs/promises'
import path from 'node:path'

export const KEEP_BUILDS = 3

const stampOf = date => date.toISOString().replace(/\D/g, '').slice(0, 14)

/** where `current` points now and what it says about itself (publish.json), or null */
export async function currentBuild (outDir) {
  try {
    const target = await fs.readlink(path.join(outDir, 'current'))
    const info = JSON.parse(await fs.readFile(path.join(outDir, target, 'publish.json'), 'utf8').catch(() => '{}'))
    return { build: path.basename(target), ...info }
  } catch {
    return null
  }
}

/**
 * copy the handbook and the pages into a new build and make it the current one
 * @param {{ siteDir: string, outDir: string, pages: Record<string, string>, info?: object, now?: Date }} args
 */
export async function publishDocs ({ siteDir, outDir, pages, info = {}, now = new Date() }) {
  const builds = path.join(outDir, 'builds')
  await fs.mkdir(builds, { recursive: true })
  let stamp = stampOf(now)
  // two publications within one second get distinct folders
  for (let n = 1; await fs.stat(path.join(builds, stamp)).then(() => true, () => false); n++) {
    stamp = `${stampOf(now)}-${n}`
  }
  const tmp = path.join(builds, `.${stamp}.tmp`)
  await fs.rm(tmp, { recursive: true, force: true })
  await fs.cp(siteDir, tmp, { recursive: true })
  for (const [name, html] of Object.entries(pages)) {
    await fs.writeFile(path.join(tmp, path.basename(name)), html)
  }
  // only time and version: the file is public like the rest of the site
  await fs.writeFile(path.join(tmp, 'publish.json'), `${JSON.stringify({ published_at: now.toISOString(), ...info })}\n`)
  await fs.rename(tmp, path.join(builds, stamp))
  // relative, so the link also resolves inside the web server's container (other mount point)
  const link = path.join(outDir, 'current.new')
  await fs.rm(link, { force: true })
  await fs.symlink(path.join('builds', stamp), link)
  await fs.rename(link, path.join(outDir, 'current'))
  await prune(builds, stamp)
  return stamp
}

async function prune (builds, keep) {
  const names = (await fs.readdir(builds, { withFileTypes: true }))
    .filter(e => e.isDirectory() && !e.name.startsWith('.'))
    .map(e => e.name)
    .toSorted()
  const old = names.slice(0, Math.max(0, names.length - KEEP_BUILDS)).filter(n => n !== keep)
  await Promise.all(old.map(n => fs.rm(path.join(builds, n), { recursive: true, force: true })))
}
