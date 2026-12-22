import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GatewayError } from '../src/gateway.js'
import { createSecrets } from '../src/secrets.js'
import { createStorageTarget, missingSecret, normalizeTarget, remoteOf, viewOf } from '../src/storage-target.js'

const s3 = { kind: 's3', config: { endpoint: 'https://s3.example.org', region: 'eu', bucket: 'files/sms' }, secrets: { access_key_id: 'AK', secret_access_key: 'sk-geheimer-wert' } }

test('normalizing: checks what the browser sent', () => {
  assert.deepEqual(normalizeTarget({ kind: 'local' }), { kind: 'local', config: {}, secrets: {} })
  assert.equal(normalizeTarget(s3).config.provider, 'Other')
  assert.equal(normalizeTarget({ ...s3, config: { bucket: 'files' } }).config.provider, 'AWS')
  assert.throws(() => normalizeTarget({ ...s3, config: { endpoint: 'ftp://x', bucket: 'files' } }), /https/)
  assert.throws(() => normalizeTarget({ ...s3, config: { bucket: '' } }), /Bucket/)
  assert.throws(() => normalizeTarget({ kind: 'nextcloud', config: { url: 'cloud', user: 'a' } }), /https/)
  assert.throws(() => normalizeTarget({ kind: 'nextcloud', config: { url: 'https://c.example.org/dav', user: 'a', path: '../x' } }), /\.\./)
  assert.throws(() => normalizeTarget({ kind: 'gdrive', config: { shared_drive_id: 'x' } }), /ID/)
  assert.throws(() => normalizeTarget({ kind: 'gdrive', config: { shared_drive_id: '0ABCDEFGHIJKLM' }, secrets: { service_account: '{"a":1}' } }), /JSON/)
  assert.throws(() => normalizeTarget({ kind: 'ftp' }), /Unbekannte/)
  const nc = normalizeTarget({ kind: 'nextcloud', config: { url: ' https://c.example.org/remote.php/dav/files/me/ ', user: 'me', path: '/SMS/Dateien/' }, secrets: { password: 'pw' } })
  assert.equal(nc.config.path, 'SMS/Dateien')
  assert.equal(nc.config.vendor, 'nextcloud')
  assert.equal(normalizeTarget({ kind: 'nextcloud', config: { url: 'https://c.example.org/dav', user: 'a', vendor: 'other' } }).config.vendor, 'other')
})

test('remotes: rclone type, options and base folder per kind', () => {
  assert.deepEqual(remoteOf({ kind: 'local' }), { type: 'local', base: '/data', parameters: {} })
  const r = remoteOf(s3)
  assert.equal(r.type, 's3')
  assert.equal(r.base, 'files/sms')
  assert.equal(r.parameters.endpoint, 'https://s3.example.org')
  assert.equal(r.parameters.access_key_id, 'AK')
  const nc = remoteOf({ kind: 'nextcloud', config: { url: 'https://c.example.org/dav', user: 'me', path: 'SMS' }, secrets: { password: 'pw' } })
  assert.deepEqual([nc.type, nc.base, nc.parameters.vendor, nc.parameters.pass], ['webdav', 'SMS', 'nextcloud', 'pw'])
  const gd = remoteOf({ kind: 'gdrive', config: { shared_drive_id: '0ABC', path: '' }, secrets: { service_account: '{}' } })
  assert.deepEqual([gd.type, gd.parameters.team_drive], ['drive', '0ABC'])
})

test('missing secrets and the view never show secrets', () => {
  assert.match(missingSecret({ kind: 's3', secrets: { access_key_id: 'a' } }), /Schlüssel/)
  assert.equal(missingSecret(s3), '')
  const view = viewOf(s3)
  assert.equal(JSON.stringify(view).includes('sk-geheimer-wert'), false)
  assert.equal(view.has_secret, true)
  assert.equal(viewOf(null), null)
})

/** a database that holds the one row, and a gateway that records what it was told */
function setup ({ jobs = [] } = {}) {
  let row = null
  const calls = []
  const tx = (strings, ...values) => {
    const sql = strings.join('?')
    if (/insert into public.storage_target/.test(sql)) {
      const [kind, config, secret_enc, next, job] = values
      row = { id: true, kind, config, secret_enc, next, job }
      return []
    }
    return row ? [row] : []
  }
  tx.json = v => v
  const db = { asService: async fn => fn(tx), logEvent: async () => {} }
  const gateway = {
    calls,
    serving: [],
    async serveList () {
      return gateway.serving
    },
    async serveStop (id) {
      calls.push(['serveStop', id])
      gateway.serving = gateway.serving.filter(s => s.id !== id)
    },
    async serveStart (params) {
      calls.push(['serveStart', params])
      gateway.serving = [{ id: 's3-1' }]
    },
    async setRemote (name, type) {
      calls.push(['setRemote', name, type])
    },
    async deleteRemote (name) {
      calls.push(['deleteRemote', name])
    },
    async mkdir (fs, remote) {
      calls.push(['mkdir', fs, remote])
    },
    async list () {
      return {}
    },
    async purge () {},
    async copyAsync (src, dst) {
      calls.push(['copyAsync', src, dst])
      return 7
    },
    async copy (src, dst) {
      calls.push(['copy', src, dst])
    },
    async size (fs) {
      return fs.startsWith('current') ? { count: 10, bytes: 1000 } : { count: gateway.copied ?? 10, bytes: 1000 }
    },
    async jobStatus () {
      return jobs.shift() ?? { finished: true, success: true }
    },
    async stats () {
      return { bytes: 5, totalBytes: 10, transfers: 1, totalTransfers: 2 }
    },
    async stopJob () {},
  }
  const target = createStorageTarget({ db, secrets: createSecrets('k'), gateway, lookup: async () => [{ address: '93.184.216.34' }], serveKey: 'KEY', serveSecret: 'SECRET' })
  return { target, gateway, calls, row: () => row }
}

test('serving: the gateway gets the stored target (local by default) once, not again while it serves', async () => {
  const { target, calls } = setup()
  assert.equal(await target.ensureServing(), true)
  const start = calls.find(c => c[0] === 'serveStart')[1]
  assert.deepEqual([start.type, start.fs, start.addr, start.auth_key], ['s3', 'current:/data', ':9000', '"KEY,SECRET"'])
  assert.equal(await target.ensureServing(), false)
})

test('a move: copy, then switch over, then the new target is the current one', async () => {
  const { target, calls, row } = setup()
  await target.ensureServing()
  await target.startMove(s3, 'user-1')
  assert.ok(calls.some(c => c[0] === 'copyAsync' && c[1] === 'current:/data/sms-storage' && c[2] === 'next:files/sms/sms-storage'))
  assert.equal(row().job.state, 'copying')
  assert.equal(row().next.secret_enc.startsWith('v2:'), true)
  assert.equal(JSON.stringify(row().next).includes('sk-geheimer-wert'), false)

  const status = await target.status()
  assert.equal(status.job.state, 'copied')
  assert.equal(status.next.kind, 's3')
  assert.equal(JSON.stringify(status).includes('sk-geheimer-wert'), false)

  const done = await target.switchOver('user-1')
  assert.equal(done.files, 10)
  assert.equal(row().kind, 's3')
  assert.equal(row().next, null)
  const start = calls.findLast(c => c[0] === 'serveStart')[1]
  assert.equal(start.fs, 'current:files/sms')
  assert.equal(await target.currentKind(), 's3')
})

test('a move that is not copied yet cannot be switched; a failed check does not switch', async () => {
  const { target, gateway, row } = setup({ jobs: [{ finished: false }] })
  await target.ensureServing()
  await target.startMove(s3, 'u')
  await assert.rejects(() => target.switchOver('u'), /Kopieren/)
  gateway.copied = 4
  await target.status()
  await assert.rejects(() => target.switchOver('u'), /Prüfung/)
  assert.equal(row().kind, 'local')
})

test('a failing connection test stops the move, the same target is refused', async () => {
  const { target, gateway } = setup()
  await target.ensureServing()
  gateway.mkdir = async () => {
    throw new GatewayError('AccessDenied')
  }
  await assert.rejects(() => target.startMove(s3, 'u'), /Verbindung hat nicht geklappt/)
  const failed = await target.test(s3)
  assert.equal(failed.ok, false)
  assert.ok(!/AccessDenied/.test(failed.error), 'what the server answered stays in the log')
  const ok = setup()
  await ok.target.ensureServing()
  await assert.rejects(() => ok.target.startMove({ kind: 'local' }, 'u'), /schon der jetzige/)
})

test('a lost job (gateway restarted) is reported as failed', async () => {
  const { target, gateway } = setup()
  await target.ensureServing()
  await target.startMove(s3, 'u')
  gateway.jobStatus = async () => {
    throw new GatewayError('job not found')
  }
  const status = await target.status()
  assert.equal(status.job.state, 'failed')
  assert.match(status.job.error, /neu gestartet/)
})

test('cancel drops the move', async () => {
  const { target, row } = setup()
  await target.ensureServing()
  await target.startMove(s3, 'u')
  await target.cancel('u')
  assert.equal(row().next, null)
  assert.equal(row().job, null)
})

/* eslint-disable unicorn/prefer-https -- the test names plain http addresses on purpose */
test('targets must be public https servers: no internal names or addresses, no credentials, no control characters (#243)', () => {
  const at = endpoint => ({ ...s3, config: { ...s3.config, endpoint } })
  for (const bad of ['http://s3.example.org', 'https://rest:3000/', 'https://localhost', 'https://127.0.0.1', 'https://169.254.169.254/latest', 'https://10.0.0.5',
    'https://172.20.1.1', 'https://192.168.1.1', 'https://100.64.0.1', 'https://[::1]/', 'https://[fd00::1]/', 'https://[::ffff:10.0.0.1]/', 'https://db.internal',
    'https://nas.local', 'https://0x7f000001/', 'https://user:pw@s3.example.org']) {
    assert.throws(() => normalizeTarget(at(bad)), /Adresse/, bad)
  }
  assert.equal(normalizeTarget(at('https://s3.example.org')).config.endpoint, 'https://s3.example.org')
  assert.throws(() => normalizeTarget({ ...s3, config: { ...s3.config, region: 'eu\nendpoint = https://evil.example' } }), /Zeilenumbrüche/)
  assert.throws(() => normalizeTarget({ ...s3, secrets: { ...s3.secrets, access_key_id: 'AK\r\nx' } }), /Zeilenumbrüche/)
  assert.throws(() => normalizeTarget({ kind: 'nextcloud', config: { url: 'https://nextcloud:8080/dav', user: 'a' } }), /öffentlicher/)
  // stand-in servers of the tests are allowed only when the installation says so
  assert.equal(normalizeTarget(at('http://sms-e2e-s3:9000'), { allowPrivate: true }).config.endpoint, 'http://sms-e2e-s3:9000')
})

test('a name that points to an internal address is refused when the target is used (#243)', async () => {
  const gateway = { setRemote: async () => {}, deleteRemote: async () => {}, mkdir: async () => {}, list: async () => [], purge: async () => {} }
  const db = { asService: async fn => fn(Object.assign(() => Promise.resolve([]), { json: v => v })), asUser: async () => [] }
  const target = createStorageTarget({ db, secrets: createSecrets('k'), gateway, lookup: async () => [{ address: '10.0.0.8' }], serveKey: 'K', serveSecret: 'S' })
  const res = await target.test(s3)
  assert.equal(res.ok, false)
  assert.match(res.error, /öffentlicher Server/)
})
