// Where the files live: one storage for the installation (this server, S3, Nextcloud/WebDAV or Google Drive), chosen in the app.
// Storage (Supabase) always talks S3 to the gateway (gateway.js); this module tells the gateway what is behind it, moves the files when
// the choice changes (copy, check, switch; the old storage stays untouched) and keeps the credentials encrypted in `storage_target`.
import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { HttpError } from './errors.js'
import { GatewayError } from './gateway.js'
import { STORAGE_PLACE } from './secrets.js'

export const BUCKET = 'sms-storage'
export const KINDS = { local: 'Dieser Server', s3: 'S3-Speicher', nextcloud: 'Nextcloud (WebDAV)', gdrive: 'Google Drive' }
const LOCAL = { kind: 'local', config: {}, secrets: {} }

/** an address that is not on the public internet: loopback, private, link-local (cloud metadata), carrier-grade NAT, multicast, unspecified */
export function isPrivateAddress (address) {
  const a = String(address).toLowerCase().replace(/^\[|\]$/g, '')
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a)
  if (mapped) {
    return isPrivateAddress(mapped[1])
  }
  if (isIP(a) === 4) {
    const [x, y] = a.split('.').map(Number)
    return x === 0 || x === 10 || x === 127 || x >= 224 || (x === 100 && y >= 64 && y <= 127) || (x === 169 && y === 254)
      || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 192 && y === 0) || (x === 198 && (y === 18 || y === 19))
  }
  if (isIP(a) === 6) {
    return a === '::' || a === '::1' || /^f[cd]/.test(a) || /^fe[89ab]/.test(a) || a.startsWith('ff')
  }
  return false
}

/** a host that is a service name or an internal name rather than something on the internet */
function internalName (host) {
  return host === 'localhost' || !host.includes('.') || /\.(?:local|localhost|internal|lan|home\.arpa|localdomain)$/.test(host)
}

/** the address of a server the browser named: https only, no credentials in it, nothing internal (#243) */
function publicUrl (value, what, allowPrivate, hint = '') {
  const notHttps = new HttpError(400, `Die Adresse ${what} muss mit https:// beginnen${hint}.`)
  let url
  try {
    url = new URL(value)
  } catch {
    throw notHttps
  }
  if (url.protocol !== 'https:' && !(allowPrivate && url.protocol === 'http:')) {
    throw notHttps
  }
  if (url.username || url.password) {
    throw new HttpError(400, `Die Adresse ${what} darf keine Zugangsdaten enthalten.`)
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!allowPrivate && (internalName(host) || isPrivateAddress(host))) {
    throw new HttpError(400, `Die Adresse ${what} muss ein öffentlicher Server sein.`)
  }
  return url
}

const text = (v, max = 300) => String(v ?? '').trim().slice(0, max)
const folder = v => text(v).replaceAll('\\', '/').replace(/^\/+|\/+$/g, '')

/** checks what the browser sent and returns it cleaned up: { kind, config, secrets } (secrets may be empty = keep the stored ones) */
export function normalizeTarget (input, { allowPrivate = false } = {}) {
  const plain = [...Object.values(input?.config ?? {}), ...Object.entries(input?.secrets ?? {}).filter(([k]) => k !== 'service_account').map(([, v]) => v), input?.kind]
  for (const v of plain) {
    // a line break in a value could smuggle further settings into the rclone configuration (the Google key is JSON and is parsed below)
    if (typeof v === 'string' && [...v].some(ch => ch.codePointAt(0) < 32 || ch.codePointAt(0) === 127)) {
      throw new HttpError(400, 'Eingaben dürfen keine Steuerzeichen oder Zeilenumbrüche enthalten.')
    }
  }
  const kind = input?.kind
  const c = input?.config ?? {}
  const s = input?.secrets ?? {}
  const path = folder(c.path)
  if (path.split('/').includes('..')) {
    throw new HttpError(400, 'Der Ordner darf „..“ nicht enthalten.')
  }
  switch (kind) {
    case 'local': {
      return { ...LOCAL }
    }
    case 's3': {
      const endpoint = text(c.endpoint)
      if (endpoint) {
        publicUrl(endpoint, 'des S3-Servers', allowPrivate)
      }
      const bucket = folder(c.bucket)
      if (!/^[a-z0-9][\w.-]{1,62}(?:\/\S*)?$/i.test(bucket)) {
        throw new HttpError(400, 'Bitte einen Bucket-Namen angeben (optional mit Ordner: bucket/ordner).')
      }
      return {
        kind, config: { endpoint, region: text(c.region, 40), bucket, provider: endpoint ? 'Other' : 'AWS' },
        secrets: { access_key_id: text(s.access_key_id, 200), secret_access_key: text(s.secret_access_key, 400) },
      }
    }
    case 'nextcloud': {
      const url = text(c.url)
      publicUrl(url, 'des Servers', allowPrivate, ', z. B. https://cloud.example.org/remote.php/dav/files/NUTZER/')
      if (!text(c.user)) {
        throw new HttpError(400, 'Bitte den Benutzernamen angeben.')
      }
      return { kind, config: { url, user: text(c.user, 200), path, vendor: c.vendor === 'other' ? 'other' : 'nextcloud' }, secrets: { password: text(s.password, 400) } }
    }
    case 'gdrive': {
      const drive = text(c.shared_drive_id, 100)
      if (!/^[\w-]{10,100}$/.test(drive)) {
        throw new HttpError(400, 'Bitte die ID des geteilten Laufwerks angeben (letzter Teil der Adresse in Google Drive).')
      }
      let account = text(s.service_account, 20_000)
      if (account) {
        try {
          const parsed = JSON.parse(account)
          if (!parsed.client_email || !parsed.private_key) {
            throw new Error('incomplete')
          }
          account = JSON.stringify(parsed)
        } catch {
          throw new HttpError(400, 'Der Schlüssel des Dienstkontos muss die JSON-Datei von Google sein (mit client_email und private_key).')
        }
      }
      return { kind, config: { shared_drive_id: drive, path }, secrets: { service_account: account } }
    }
    default: {
      throw new HttpError(400, 'Unbekannte Art von Speicher.')
    }
  }
}

/** a target must have its secrets to be used */
export function missingSecret (target) {
  const s = target.secrets ?? {}
  switch (target.kind) {
    case 's3': { return s.access_key_id && s.secret_access_key ? '' : 'Zugangsschlüssel und Geheimer Schlüssel fehlen.' }
    case 'nextcloud': { return s.password ? '' : 'Das Passwort (am besten ein App-Passwort) fehlt.' }
    case 'gdrive': { return s.service_account ? '' : 'Der Schlüssel des Dienstkontos fehlt.' }
    default: { return '' }
  }
}

/** the rclone remote of a target: its type, options and the folder inside it that holds the bucket folder */
export function remoteOf (target) {
  const c = target.config ?? {}
  const s = target.secrets ?? {}
  switch (target.kind) {
    case 's3': {
      return {
        type: 's3', base: c.bucket,
        parameters: {
          provider: c.provider || 'Other', env_auth: 'false', access_key_id: s.access_key_id ?? '', secret_access_key: s.secret_access_key ?? '',
          ...(c.endpoint ? { endpoint: c.endpoint } : {}), ...(c.region ? { region: c.region } : {}), force_path_style: 'true',
        },
      }
    }
    case 'nextcloud': {
      return { type: 'webdav', base: c.path ?? '', parameters: { url: c.url, vendor: c.vendor === 'other' ? 'other' : 'nextcloud', user: c.user, pass: s.password ?? '' } }
    }
    case 'gdrive': {
      return {
        type: 'drive', base: c.path ?? '',
        parameters: { scope: 'drive', service_account_credentials: s.service_account ?? '', team_drive: c.shared_drive_id, use_trash: 'true' },
      }
    }
    default: {
      return { type: 'local', base: '/data', parameters: {} }
    }
  }
}

const fsOf = (name, base) => `${name}:${base ?? ''}`
const objects = (name, base) => `${fsOf(name, base)}${base && !base.endsWith('/') ? '/' : ''}${BUCKET}`

/** what the browser may see of a target: never a secret, only whether it is set */
export function viewOf (target) {
  return target
    ? { kind: target.kind, name: KINDS[target.kind], config: target.config ?? {}, has_secret: !missingSecret({ ...target, secrets: target.secrets ?? {} }) || target.kind === 'local' }
    : null
}

export function createStorageTarget ({ db, secrets, gateway, allowPrivate = false, lookup = dnsLookup, serveKey, serveSecret, log = { info () {}, warn () {} }, now = () => Date.now() }) {
  const sealed = value => (Object.keys(value ?? {}).length > 0 ? secrets.encrypt(JSON.stringify(value), STORAGE_PLACE) : null)
  const opened = enc => {
    if (!enc) {
      return {}
    }
    const plain = secrets.decrypt(enc, STORAGE_PLACE)
    return plain ? JSON.parse(plain) : null
  }

  async function row () {
    return (await db.asService(tx => tx`select * from public.storage_target where id`))[0] ?? null
  }

  /** the stored target with its secrets opened; null secrets = unreadable (key changed) */
  function decode (r) {
    if (!r) {
      return { ...LOCAL }
    }
    return { kind: r.kind, config: r.config ?? {}, secrets: opened(r.secret_enc) }
  }
  function decodeNext (r) {
    return r?.next ? { kind: r.next.kind, config: r.next.config ?? {}, secrets: opened(r.next.secret_enc) } : null
  }

  async function save (fields, by) {
    const r = await row()
    const merged = { kind: r?.kind ?? 'local', config: r?.config ?? {}, secret_enc: r?.secret_enc ?? null, next: r?.next ?? null, job: r?.job ?? null, ...fields }
    await db.asService(tx => tx`
      insert into public.storage_target (id, kind, config, secret_enc, next, job, updated_at, updated_by)
      values (true, ${merged.kind}, ${tx.json(merged.config)}, ${merged.secret_enc}, ${merged.next ? tx.json(merged.next) : null},
              ${merged.job ? tx.json(merged.job) : null}, now(), ${by ?? null})
      on conflict (id) do update set kind = excluded.kind, config = excluded.config, secret_enc = excluded.secret_enc, next = excluded.next,
        job = excluded.job, updated_at = now(), updated_by = excluded.updated_by`)
  }

  /** makes the gateway serve this target as S3 (the remote "current") */
  async function serve (target) {
    const remote = remoteOf(target)
    for (const s of await gateway.serveList()) {
      await gateway.serveStop(s.id)
    }
    await gateway.setRemote('current', remote.type, remote.parameters)
    await gateway.mkdir(fsOf('current', remote.base), BUCKET)
    await gateway.serveStart({
      type: 's3', fs: fsOf('current', remote.base), addr: ':9000', auth_key: `"${serveKey},${serveSecret}"`,
      vfs_cache_mode: 'full', vfs_cache_max_size: '2G', vfs_cache_max_age: '168h', dir_cache_time: '30m',
    })
  }

  /** writes and deletes a folder in the target: proves that it can be used */
  /** a name that points to an internal address (or does not resolve) is no public server either: checked when it is used, not only when typed */
  async function publicHost (target) {
    const c = target.config ?? {}
    const raw = target.kind === 's3' ? c.endpoint : (target.kind === 'nextcloud' ? c.url : '')
    if (allowPrivate || !raw) {
      return true
    }
    const host = new URL(raw).hostname.replace(/^\[|\]$/g, '')
    if (isIP(host)) {
      return true
    }
    try {
      const found = await lookup(host, { all: true })
      return found.length > 0 && found.every(f => !isPrivateAddress(f.address))
    } catch {
      return false
    }
  }

  async function probe (target) {
    const missing = missingSecret(target)
    if (missing) {
      return { ok: false, error: missing }
    }
    if (!await publicHost(target)) {
      return { ok: false, error: 'Dieser Server ist nicht erreichbar oder kein öffentlicher Server.' }
    }
    const remote = remoteOf(target)
    const name = `probe${now()}`
    const check = `.sms-check-${now()}`
    try {
      await gateway.setRemote(name, remote.type, remote.parameters)
      const fs = fsOf(name, remote.base)
      await gateway.mkdir(fs, BUCKET)
      await gateway.mkdir(fs, `${BUCKET}/${check}`)
      await gateway.list(fs, BUCKET)
      await gateway.purge(fs, `${BUCKET}/${check}`)
      return { ok: true }
    } catch (error) {
      // what the server answered goes to the log only: the browser gets a general text (the answer could tell about internal addresses)
      log.warn({ kind: target.kind, err: error instanceof GatewayError ? error.message : String(error) }, 'storage target probe failed')
      return { ok: false, error: 'Die Verbindung hat nicht geklappt. Prüfe Adresse, Ordner und Zugangsdaten.' }
    } finally {
      await gateway.deleteRemote(name)
    }
  }

  /** the secrets the browser did not send are those stored for the same kind of target */
  function withStored (cleaned, r) {
    const stored = decode(r)
    if (stored.kind !== cleaned.kind || stored.secrets === null) {
      return cleaned
    }
    const merged = { ...stored.secrets, ...Object.fromEntries(Object.entries(cleaned.secrets ?? {}).filter(([, v]) => v)) }
    return { ...cleaned, secrets: merged }
  }

  function jobView (job, extra = {}) {
    return job ? { state: job.state, started_at: job.started_at, finished_at: job.finished_at ?? null, error: job.error ?? null, ...extra } : null
  }

  /** the state of a running move, refreshed from the gateway */
  async function refresh () {
    const r = await row()
    const job = r?.job
    if (job?.state !== 'copying') {
      return { r, progress: null }
    }
    try {
      const status = await gateway.jobStatus(job.job_id)
      const stats = await gateway.stats(`job/${job.job_id}`).catch(() => ({}))
      const progress = { bytes: stats.bytes ?? 0, total_bytes: stats.totalBytes ?? 0, files: stats.transfers ?? 0, total_files: stats.totalTransfers ?? 0 }
      if (status.finished) {
        const next = status.success
          ? { ...job, state: 'copied', finished_at: new Date(now()).toISOString() }
          : { ...job, state: 'failed', error: String(status.error || 'Das Kopieren ist fehlgeschlagen.'), finished_at: new Date(now()).toISOString() }
        await save({ job: next })
        return { r: { ...r, job: next }, progress }
      }
      return { r, progress }
    } catch (error) {
      if (error instanceof GatewayError && /job not found/i.test(error.message)) {
        const next = { ...job, state: 'failed', error: 'Der Speicher-Dienst wurde neu gestartet. Bitte den Umzug noch einmal starten.' }
        await save({ job: next })
        return { r: { ...r, job: next }, progress: null }
      }
      return { r, progress: null }
    }
  }

  return {
    probe,

    /** the kind of storage in use (admin.js: Dateien page) */
    async currentKind () {
      return (await row())?.kind ?? 'local'
    },

    /** serving: is the gateway there and does it serve? */
    async status () {
      const { r, progress } = await refresh()
      let serving = false
      let up = true
      try {
        serving = (await gateway.serveList()).length > 0
      } catch {
        up = false
      }
      const current = decode(r)
      return {
        mode: 'gateway', gateway: up ? 'up' : 'down', serving, secrets_readable: current.secrets !== null,
        current: viewOf(current), next: viewOf(decodeNext(r)), job: jobView(r?.job, progress ?? {}),
      }
    },

    /** from boot and every minute: the gateway forgets what it serves when it restarts */
    async ensureServing () {
      if ((await gateway.serveList()).length > 0) {
        return false
      }
      const target = decode(await row())
      if (target.secrets === null) {
        log.warn('storage target secrets unreadable (SETTINGS_KEY changed?), serving nothing')
        return false
      }
      await serve(target)
      log.info({ kind: target.kind }, 'storage gateway serving')
      return true
    },

    async test (input, { useSaved = false } = {}) {
      const r = await row()
      const cleaned = useSaved ? decode(r) : withStored(normalizeTarget(input, { allowPrivate }), r)
      if (cleaned.secrets === null) {
        return { ok: false, error: 'Die gespeicherten Zugangsdaten lassen sich nicht lesen (SETTINGS_KEY geändert?). Bitte neu eingeben.' }
      }
      return probe(cleaned)
    },

    /** saves the new target and starts copying everything to it */
    async startMove (input, by) {
      const r = await row()
      if (r?.job?.state === 'copying') {
        throw new HttpError(409, 'Es läuft schon ein Umzug.')
      }
      const cleaned = withStored(normalizeTarget(input, { allowPrivate }), r)
      const current = decode(r)
      if (current.secrets === null) {
        throw new HttpError(422, 'Die gespeicherten Zugangsdaten des jetzigen Speichers lassen sich nicht lesen (SETTINGS_KEY geändert?).')
      }
      if (JSON.stringify([cleaned.kind, cleaned.config, cleaned.secrets]) === JSON.stringify([current.kind, current.config, current.secrets])) {
        throw new HttpError(422, 'Das ist schon der jetzige Speicher.')
      }
      if (cleaned.kind !== 'local' && !secrets.configured) {
        throw new HttpError(503, 'Zugangsdaten können nicht gespeichert werden: SETTINGS_KEY fehlt auf dem Server.')
      }
      const result = await probe(cleaned)
      if (!result.ok) {
        throw new HttpError(422, result.error)
      }
      const from = remoteOf(current)
      const to = remoteOf(cleaned)
      await gateway.setRemote('current', from.type, from.parameters)
      await gateway.setRemote('next', to.type, to.parameters)
      await gateway.mkdir(fsOf('next', to.base), BUCKET)
      const jobId = await gateway.copyAsync(objects('current', from.base), objects('next', to.base))
      await save({
        next: { kind: cleaned.kind, config: cleaned.config, secret_enc: sealed(cleaned.secrets) },
        job: { state: 'copying', job_id: jobId, started_at: new Date(now()).toISOString() },
      }, by)
      log.info({ from: current.kind, to: cleaned.kind, by }, 'storage move started')
    },

    /** copy once more, compare, switch the gateway over, make the new target the current one */
    async switchOver (by) {
      const { r } = await refresh()
      if (r?.job?.state !== 'copied' || !r.next) {
        throw new HttpError(409, 'Erst muss das Kopieren fertig sein.')
      }
      const current = decode(r)
      const target = decodeNext(r)
      if (current.secrets === null || target.secrets === null) {
        throw new HttpError(422, 'Zugangsdaten lassen sich nicht lesen (SETTINGS_KEY geändert?).')
      }
      const from = remoteOf(current)
      const to = remoteOf(target)
      await gateway.setRemote('current', from.type, from.parameters)
      await gateway.setRemote('next', to.type, to.parameters)
      // what was uploaded while copying
      await gateway.copy(objects('current', from.base), objects('next', to.base))
      const [before, after] = await Promise.all([gateway.size(objects('current', from.base)), gateway.size(objects('next', to.base))])
      if (after.count < before.count || after.bytes < before.bytes) {
        throw new HttpError(409, `Die Prüfung ist fehlgeschlagen: ${after.count} von ${before.count} Dateien sind im neuen Speicher. Nichts wurde umgeschaltet.`)
      }
      await gateway.setRemote('previous', from.type, from.parameters)
      await serve(target)
      await save({
        kind: target.kind, config: target.config, secret_enc: r.next.secret_enc, next: null,
        job: { state: 'done', finished_at: new Date(now()).toISOString(), files: after.count, bytes: after.bytes },
      }, by)
      // anything written in the moment of switching
      gateway.copyAsync(objects('previous', from.base), objects('current', to.base)).catch(() => {})
      log.info({ to: target.kind, files: after.count, by }, 'storage switched')
      return { files: after.count, bytes: after.bytes }
    },

    async cancel (by) {
      const r = await row()
      if (r?.job?.state === 'copying') {
        await gateway.stopJob(r.job.job_id).catch(() => {})
      }
      await save({ next: null, job: null }, by)
      await gateway.deleteRemote('next')
    },
  }
}
