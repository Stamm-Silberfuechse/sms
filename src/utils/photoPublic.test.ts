import type { TaggablePerson } from '@/types/db'
import { describe, expect, it } from 'vitest'
import { publicState } from './photoPublic'

function person (id: string, consent: boolean): TaggablePerson {
  return { id, first_name: id, last_name: 'X', nickname: null, photo_path: null, photo_consent: consent, status: 'active' }
}
const persons = new Map([['Tim', person('Tim', false)], ['Ida', person('Ida', true)]])
const done = { review: 'approved', faces_status: 'consented', faces_checked: true } as const
const tag = (person_id: string) => ({ person_id, identity: 'person' as const, confirmed: true })

describe('publicState', () => {
  it('is public when everything is in order', () => {
    expect(publicState(done, true, [tag('Ida')], persons)).toMatchObject({ tone: 'public', summary: 'Öffentlich sichtbar' })
    expect(publicState(done, false, [tag('Ida')], persons).tone).toBe('ready')
  })

  it('names who has no consent, counts unknown people', () => {
    const s = publicState(done, true, [tag('Ida'), tag('Tim'), { person_id: null, identity: 'unknown', confirmed: true }], persons)
    expect(s.tone).toBe('blocked')
    expect(s.summary).toBe('Nicht öffentlich: Tim hat keine Fotoerlaubnis')
    expect(s.reasons).toContain('Eine unbekannte Person ist zu erkennen')
  })

  it('waits for tagging, review and suggestions', () => {
    expect(publicState({ ...done, faces_checked: false }, true, [], persons).summary).toBe('Noch nicht öffentlich: Personen sind noch nicht fertig markiert')
    expect(publicState({ ...done, review: 'pending' }, true, [], persons).tone).toBe('open')
    expect(publicState(done, true, [{ person_id: 'Ida', identity: 'person', confirmed: false }], persons).tone).toBe('open')
    expect(publicState({ ...done, review: 'blocked' }, true, [], persons).tone).toBe('blocked')
  })

  it('never claims more than the database decided', () => {
    expect(publicState({ ...done, faces_status: 'unconsented' }, true, null, persons).tone).toBe('blocked')
    expect(publicState({ ...done, faces_status: 'unconsented' }, true, [], persons).tone).toBe('blocked')
    expect(publicState({ ...done, faces_status: 'unchecked' }, true, [], persons).tone).toBe('open')
  })
})
