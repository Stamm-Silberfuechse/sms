// Encrypts data for `sms-admin.py` (which talks to the database; this only knows the key). JSON in on stdin, JSON out.
//   node src/tools/seal.js key-id         the current key's id
//   node src/tools/seal.js rows           {person_details, event_registrations, sepa_runs}: clear text and values
//                                          under an older key come back encrypted with the current key
//   node src/tools/seal.js files          [{id, organization_id, storage_path}]: stored documents under an older key are
//                                          re-encrypted in place (bucket documents); prints {checked, reencrypted}
//   node src/tools/seal.js import ORG_ID  an sms-import/1 file with the persons' health and bank values encrypted
import process from 'node:process'
import { context, createVault, sealRows } from '../vault.js'

const vault = createVault({ key: process.env.DATA_KEY, oldKeys: process.env.DATA_KEY_OLD })
if (!vault.configured) {
  throw new Error('DATA_KEY is missing')
}

async function stdin () {
  let text = ''
  for await (const chunk of process.stdin) {
    text += chunk
  }
  return JSON.parse(text)
}

const [mode, arg] = process.argv.slice(2)
switch (mode) {
  case 'key-id': {
    process.stdout.write(`${vault.keyId}\n`)
    break
  }
  case 'rows': {
    process.stdout.write(JSON.stringify(sealRows(vault, await stdin())))
    break
  }
  case 'files': {
    const url = process.env.STORAGE_URL ?? 'http://storage:5000'
    const key = process.env.SERVICE_ROLE_KEY
    const headers = { authorization: `Bearer ${key}`, apikey: key }
    const objectUrl = path => `${url}/object/documents/${path.split('/').map(part => encodeURIComponent(part)).join('/')}`
    let reencrypted = 0
    const files = await stdin()
    for (const f of files) {
      const res = await fetch(objectUrl(f.storage_path), { headers })
      if (!res.ok) {
        throw new Error(`document ${f.id} cannot be read (storage ${res.status})`)
      }
      const stored = Buffer.from(await res.arrayBuffer())
      if (!vault.isStaleBytes(stored)) {
        continue
      }
      const ctx = context(f.organization_id, 'documents', f.id)
      const up = await fetch(objectUrl(f.storage_path), {
        method: 'PUT', headers: { ...headers, 'content-type': 'application/octet-stream' },
        body: vault.sealBytes(vault.openBytes(stored, ctx), ctx),
      })
      if (!up.ok) {
        throw new Error(`document ${f.id} cannot be written (storage ${up.status})`)
      }
      reencrypted++
    }
    process.stdout.write(JSON.stringify({ checked: files.length, reencrypted }))
    break
  }
  case 'import': {
    const doc = await stdin()
    const rows = sealRows(vault, {
      person_details: (doc.persons ?? []).flatMap((p, i) => ['health', 'bank']
        .filter(section => p[section] && typeof p[section] === 'object')
        .map(section => ({ index: i, section, organization_id: arg, data: p[section] }))),
    })
    for (const r of rows.person_details) {
      doc.persons[r.index][r.section] = r.data
    }
    process.stdout.write(JSON.stringify(doc))
    break
  }
  default: {
    throw new Error('usage: seal.js key-id | rows | files | import ORG_ID')
  }
}
