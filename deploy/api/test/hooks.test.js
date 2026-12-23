import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createBatcher, dispatch, handleHook, hookCandidates, hookMessage, visibleTo } from '../src/hooks.js'
import { handleNotification, KINDS } from '../src/push.js'

const log = { info () {}, warn () {}, error () {} }

const CATALOG = {
  'fundsachen|claimed': { area: 'fundsachen', event: 'claimed', title: 'Fundsache abgeholt', gate: null, check_table: 'fundsachen', path: '/fundsachen?id={ref}', batch: false },
  'fundsachen|deleted': { area: 'fundsachen', event: 'deleted', title: 'Fundsache gelöscht', gate: null, check_table: 'fundsachen', path: '', batch: false },
  'mitglieder|deleted': { area: 'mitglieder', event: 'deleted', title: 'Mitglied gelöscht', gate: 'persons.read', check_table: 'persons', path: '', batch: false },
  'rundmails|pending': { area: 'rundmails', event: 'pending', title: 'Rundmail wartet auf Freigabe', gate: 'mails.read', check_table: 'mails', path: '/mails/{ref}', batch: false },
  'fotos|photos_added': { area: 'fotos', event: 'photos_added', title: 'Neue Fotos', gate: 'galleries.write', check_table: 'galleries', path: '/fotos/{ref}', batch: true },
  'zugaenge|registered': { area: 'zugaenge', event: 'registered', title: 'Neue Registrierung', gate: 'persons.write', check_table: null, path: '/verwaltung/zugaenge?tab=freischaltungen', batch: false },
  'kassenbuch|pending': { area: 'kassenbuch', event: 'pending', title: 'Buchung wartet auf Freigabe', gate: 'ledger.read', check_table: 'ledger_entries', path: '/kassenbuch', batch: false },
  'auslagen|submitted': { area: 'auslagen', event: 'submitted', title: 'Neue Auslage', gate: 'ledger.read', check_table: 'ledger_claims', path: '/kassenbuch?tab=claims', batch: false },
  'auslagen|approved': { area: 'auslagen', event: 'approved', title: 'Auslage genehmigt', gate: 'ledger.read', check_table: 'ledger_claims', path: '/kassenbuch?tab=claims', batch: false },
  'feed|posted': { area: 'feed', event: 'posted', title: 'Neuer Beitrag im Live-Feed', gate: 'feed.write', check_table: 'event_posts', path: '/termine/{ref}/feed', batch: false },
}

/**
 * A database that answers by the query: the catalog, hooks, roles, actor names; rows exist unless listed in `gone`; as a user (asUser)
 * a login sees the row when it is in `sees`, and holds the gate permission when it is in `can`.
 */
function fakeDb ({ hooks = [], roles = [], gone = false, sees = [], can = [], rows = {} } = {}) {
  const userChecks = []
  const service = (strings, ...values) => {
    const sql = strings.join('?')
    if (sql.includes('from public.hook_events')) {
      return Promise.resolve(CATALOG[`${values[0]}|${values[1]}`] ? [CATALOG[`${values[0]}|${values[1]}`]] : [])
    }
    if (sql.includes('from public.hooks')) {
      return Promise.resolve(hooks.filter(h => values[3] === null || h.organization_id === values[3]))
    }
    if (sql.includes('select slug from public.organizations')) {
      return Promise.resolve([{ slug: `slug-${values[0]}` }])
    }
    if (sql.includes('from public.roles')) {
      return Promise.resolve(roles)
    }
    if (sql.includes('from public.accounts a where a.id')) {
      return Promise.resolve([{ name: values.at(-1) === 'actor' ? 'Lea S.' : '' }])
    }
    for (const [needle, answer] of Object.entries(rows)) {
      if (sql.includes(needle)) {
        return Promise.resolve(answer)
      }
    }
    throw new Error(`unexpected query: ${sql}`)
  }
  service.unsafe = async () => (gone ? [] : [{ '?column?': 1 }])
  return {
    userChecks,
    asService: async fn => fn(service),
    asUser: async (claims, fn) => {
      const user = (strings, ...values) => {
        userChecks.push({ claims, kind: 'gate', values })
        return Promise.resolve([{ ok: can.includes(claims.sub) }])
      }
      user.unsafe = async () => {
        userChecks.push({ claims, kind: 'row' })
        return sees.includes(claims.sub) ? [{ '?column?': 1 }] : []
      }
      return fn(user)
    },
  }
}

const authentik = {
  configured: true,
  groupMembers: async pk => ({ g1: [{ uuid: 'u1' }, { uuid: 'actor' }], g2: [{ uuid: 'u1' }, { uuid: 'u2' }] })[pk] ?? [],
}
const roles = [{ key: 'fr', authentik_group: 'g1' }, { key: 'kasse', authentik_group: 'g2' }]
const event = { type: 'hook', area: 'fundsachen', event: 'claimed', org: 'org', key: { id: 'f1' }, ref: 'f1', title: 'Jacke', detail: '', created_by: 'creator', by: 'actor' }
const hook = (extra = {}) => ({ id: 'h1', organization_id: 'org', area: 'fundsachen', event: 'claimed', to_creator: false, to_actor: false, to_roles: [], note: '', ...extra })

/** a push service that records each delivery */
function recorder () {
  const calls = []
  return {
    calls,
    push: {
      deliver: async (ids, payload, kind, options) => {
        calls.push({ ids, payload, kind, options })
        return { stored: ids.length, pushed: ids.length, mailed: 0 }
      },
    },
  }
}

test('the message comes from the catalog entry', () => {
  const m = hookMessage(CATALOG['fundsachen|claimed'], { title: 'Jacke', detail: 'blau', ref: 'f1' }, { actor: 'Lea S.', notes: ['Bitte abholen'] })
  assert.equal(m.title, 'Fundsache abgeholt: Jacke')
  assert.equal(m.body, 'blau\nVon Lea S.\nBitte abholen')
  assert.equal(m.url, '/fundsachen?id=f1')
  assert.equal(hookMessage(CATALOG['fundsachen|deleted'], { title: 'Jacke', ref: 'f1' }).url, '', 'nothing to open after deleting')
  assert.equal(hookMessage(CATALOG['fundsachen|claimed'], { title: 'Jacke', ref: null }).url, '', 'no object, no link')
  assert.equal(hookMessage(CATALOG['fotos|photos_added'], { title: 'Lager', ref: 'g', count: 12 }).body, 'Anzahl: 12')
})

test('candidates: creator, actor, the members of the chosen roles', () => {
  const members = new Map([['u1', ['fr', 'kasse']], ['actor', ['fr']], ['u2', ['kasse']]])
  assert.deepEqual([...hookCandidates(hook({ to_creator: true }), event, { members })], ['creator'])
  assert.deepEqual([...hookCandidates(hook({ to_actor: true }), event, { members })], ['actor'])
  assert.deepEqual([...hookCandidates(hook({ to_roles: ['kasse'] }), event, { members })].toSorted(), ['u1', 'u2'])
})

test('visibility: row-level security as the login while the row exists, the gate otherwise', async () => {
  const roleMap = { slug: 'stamm', members: new Map([['u1', ['fr']]]) }
  const db = fakeDb({ sees: ['u1'] })
  assert.equal(await visibleTo('u1', CATALOG['fundsachen|claimed'], event, 'org', roleMap, { db }), true)
  assert.equal(await visibleTo('u2', CATALOG['fundsachen|claimed'], event, 'org', roleMap, { db }), false)
  assert.deepEqual(db.userChecks[0].claims, { sub: 'u1', role: 'authenticated', sms: { roles: { stamm: ['fr'] } } }, 'signed in with its roles')
  const deleted = fakeDb({ gone: true, can: ['u1'] })
  const removal = { ...event, area: 'mitglieder', event: 'deleted', key: { id: 'p1' } }
  assert.equal(await visibleTo('u1', CATALOG['mitglieder|deleted'], removal, 'org', roleMap, { db: deleted }), true, 'gone: the permission decides')
  assert.equal(await visibleTo('u2', CATALOG['mitglieder|deleted'], removal, 'org', roleMap, { db: deleted }), false)
  assert.deepEqual(deleted.userChecks.at(-1).values, ['persons.read', 'org', 'org', 'persons.read'])
})

test('dispatch: one notification per login, standard recipients first, the actor and invisible logins left out', async () => {
  const db = fakeDb({
    roles,
    hooks: [hook({ to_creator: true, to_roles: ['fr'] }), hook({ id: 'h2', to_roles: ['kasse'], note: 'Bitte abholen' })],
    sees: ['creator', 'u1'],
  })
  const { push, calls } = recorder()
  const result = await dispatch(event, { db, push, authentik, log }, {
    standard: [{ ids: ['u1', 'actor'], kind: 'tasks', payload: { title: 'Standard', body: '', url: '/', topic: 'x' } }],
  })
  assert.deepEqual(calls[0].ids, ['u1'], 'standard recipients, without the actor')
  assert.equal(calls[0].kind, 'tasks')
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[1].ids, ['creator'], 'u1 already has one, u2 may not see the object, the actor caused it')
  assert.equal(calls[1].kind, 'hooks')
  assert.equal(calls[1].payload.title, 'Fundsache abgeholt: Jacke')
  assert.equal(calls[1].payload.body, 'Von Lea S.')
  assert.equal(calls[1].payload.topic, 'hook')
  assert.deepEqual(calls[1].options, { org: 'org' })
  assert.deepEqual(result, { recipients: 2, pushed: 2, mailed: 0 })
})

test('dispatch: logins named by several hooks get one notification with all notes', async () => {
  const db = fakeDb({ roles, hooks: [hook({ to_roles: ['fr'], note: 'A' }), hook({ id: 'h2', to_roles: ['kasse'], note: 'B' })], sees: ['u1', 'u2'] })
  const { push, calls } = recorder()
  await dispatch(event, { db, push, authentik, log })
  const all = calls.flatMap(c => c.ids)
  assert.deepEqual(all.toSorted(), ['u1', 'u2'], 'each once')
  const u1 = calls.find(c => c.ids.includes('u1'))
  assert.match(u1.payload.body, /A\nB/)
})

test('dispatch: the test button keeps the actor', async () => {
  const db = fakeDb({ roles, sees: ['actor'] })
  const { push, calls } = recorder()
  const result = await dispatch({ ...event, key: null, ref: null }, { db: { ...db, asUser: async (claims, fn) => fn(Object.assign(async () => [{ ok: true }], { unsafe: async () => [] })) }, push, authentik, log }, { hooks: [hook({ to_actor: true })], keepActor: true })
  assert.deepEqual(calls[0].ids, ['actor'])
  assert.equal(result.recipients, 1)
})

test('an installation-wide event reaches the hooks of every organization', async () => {
  const db = fakeDb({
    roles,
    hooks: [hook({ organization_id: 'a', area: 'zugaenge', event: 'registered', to_roles: ['fr'] }), hook({ id: 'h2', organization_id: 'b', area: 'zugaenge', event: 'registered', to_roles: ['kasse'] })],
    can: ['u1', 'u2'],
  })
  const { push, calls } = recorder()
  await dispatch({ area: 'zugaenge', event: 'registered', org: null, key: null, ref: null, title: 'Paula', detail: 'paula@example.org', by: null }, { db, push, authentik, log })
  assert.deepEqual(calls.map(c => c.options.org), ['a', 'b'])
  assert.deepEqual(calls.flatMap(c => c.ids).toSorted(), ['u1', 'u2'], 'u1 is in both, once')
})

test('batched events: one notification per object with the number of rows', async () => {
  const runs = []
  const batcher = createBatcher(e => runs.push(e), 20)
  batcher.add({ org: 'o', area: 'fotos', event: 'photos_added', ref: 'g1', title: 'Lager' })
  batcher.add({ org: 'o', area: 'fotos', event: 'photos_added', ref: 'g1', title: 'Lager' })
  batcher.add({ org: 'o', area: 'fotos', event: 'photos_added', ref: 'g2', title: 'Fahrt' })
  assert.equal(batcher.size(), 2)
  await new Promise(resolve => setTimeout(resolve, 50))
  assert.deepEqual(runs.map(r => [r.ref, r.count]).toSorted(), [['g1', 2], ['g2', 1]])
})

test('handleHook: unknown events are skipped, batched ones wait, a pending mail goes to the approvers', async () => {
  const warned = []
  await handleHook({ ...event, area: 'nope' }, { db: fakeDb(), push: {}, authentik, log: { ...log, warn: (...a) => warned.push(a) } })
  assert.equal(warned.length, 1)
  const added = []
  await handleHook({ ...event, area: 'fotos', event: 'photos_added' }, { db: fakeDb(), push: {}, authentik, log, batcher: { add: e => added.push(e) } })
  assert.equal(added.length, 1)
  const { push, calls } = recorder()
  await handleHook({ ...event, area: 'rundmails', event: 'pending', key: { id: 'm1' }, ref: 'm1', title: 'Sommerlager' }, { db: fakeDb({ roles }), push, authentik, log })
  assert.deepEqual(calls[0].ids, ['u1', 'u2'], 'approvers without the actor')
  assert.equal(calls[0].kind, 'tasks')
  assert.equal(calls[0].payload.url, '/mails/m1')
})

test('older announcements go through the same path: a booking, a claim, a feed post', async () => {
  const { push, calls } = recorder()
  const rows = {
    'from public.ledger_entries': [{ text: 'Zeltkauf', amount_cents: 123_456, created_by: 'kasse-1' }],
    'from public.ledger_claims': [{ title: 'Zeltheringe', claimant_name: 'Helfer', amount_cents: 500, status_note: '' }],
    'from public.event_posts': [{ body: 'Wir sind angekommen!', author_account: 'author', title: 'Großfahrt', photos: 0 }],
    'from public.feed_subscriptions': [{ account_id: 'a' }, { account_id: 'author' }],
  }
  const db = fakeDb({ roles, rows })
  await handleNotification({ type: 'ledger_pending', entry_id: 'e', organization_id: 'o', by: 'actor' }, { db, push, authentik, log })
  assert.equal(calls[0].payload.title, 'Buchung wartet auf Freigabe')
  assert.match(calls[0].payload.body, /Zeltkauf \(1\.234,56\s€\)/)
  assert.equal(calls[0].kind, 'tasks')
  calls.length = 0
  await handleNotification({ type: 'ledger_claim', claim_id: 'c', status: 'approved', organization_id: 'o', to: 'u2', by: 'actor' }, { db, push, authentik, log })
  assert.deepEqual(calls.map(c => [c.ids, c.kind, c.payload.title]), [
    [['u2'], 'personal', 'Deine Auslage ist genehmigt'],
    [['u1'], 'tasks', 'Auslage genehmigt: zu erstatten'],
  ], 'the claimant first, the team without the claimant and the actor')
  calls.length = 0
  await handleNotification({ type: 'feed_post', post_id: 'p', event_id: 'e', organization_id: 'o', by: 'author' }, { db, push, authentik, log })
  assert.deepEqual(calls[0].ids, ['a'])
  assert.equal(calls[0].kind, 'feed')
  assert.equal(calls[0].payload.url, '/termine/e/feed')
})

test('the catalog of the migration has a known kind and only checkable tables', () => {
  const sql = readFileSync(new URL('../../db/migrations/0105_hooks_all.sql', import.meta.url), 'utf8')
  const rows = [...sql.matchAll(/^\s+\('([a-z_]+)', '([a-z_]+)', '[^']+', '[^']+', '[^']+', (null|'[a-z.]+'), (null|'[a-z_]+'), '([^']*)', (true|false), \d+\)/gm)]
  assert.ok(rows.length >= 40, `found ${rows.length} catalog rows`)
  for (const [, area, ev, , table, path] of rows) {
    assert.ok(path === '' || path.startsWith('/'), `${area}.${ev}: the link is a page of the app`)
    assert.ok(table === 'null' || /^'[a-z_]+'$/.test(table), `${area}.${ev}`)
  }
  assert.deepEqual(KINDS.toSorted(), ['announcement', 'feed', 'hooks', 'personal', 'tasks'])
  assert.match(sql, /\(hooks\|tasks\|personal\|feed\|announcement\)/, 'the check constraint knows the same kinds')
})
