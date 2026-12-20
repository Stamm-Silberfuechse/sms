// Whether a photo is shown publicly, and why not, in words. The decision itself is the database's
// (gallery_photos.faces_status, app.photo_is_public); this explains it from the same data.
import type { GalleryPhoto, PhotoFace, TaggablePerson } from '@/types/db'

export type PublicTone = 'public' | 'ready' | 'blocked' | 'open'

export interface PublicState {
  tone: PublicTone
  /** one line, e.g. "Öffentlich sichtbar" or "Nicht öffentlich: Tim ohne Fotoerlaubnis" */
  summary: string
  reasons: string[]
}

/** what a photo may be used for: the website (public galleries), social media, print */
export type Use = 'website' | 'social' | 'print'
export const USES: Record<Use, { label: string, icon: string }> = {
  website: { label: 'Website', icon: 'mdi-web' },
  social: { label: 'Social Media', icon: 'mdi-share-variant-outline' },
  print: { label: 'Print', icon: 'mdi-printer-outline' },
}
type Consents = Pick<TaggablePerson, 'photo_consent' | 'photo_consent_social' | 'photo_consent_print'>
const CONSENT_KEY: Record<Use, keyof Consents> = { website: 'photo_consent', social: 'photo_consent_social', print: 'photo_consent_print' }

export const consentFor = (p: Consents, use: Use): boolean => p[CONSENT_KEY[use]]
export const allowedUses = (p: Consents): Use[] => (Object.keys(USES) as Use[]).filter(u => consentFor(p, u))

/** "Website, Print" or "keine Fotoerlaubnis" */
export function consentText (p: Consents): string {
  const uses = allowedUses(p)
  return uses.length === 0 ? 'keine Fotoerlaubnis' : `Fotoerlaubnis: ${uses.map(u => USES[u].label).join(', ')}`
}

export interface UseState { use: Use, ok: boolean | null, reason: string }

/**
 * Per use: may this photo be used for it? true when everyone tagged agreed and nobody unknown is on it; false with the reason
 * otherwise; null while the tagging is not finished.
 */
export function useStates (
  photo: Pick<GalleryPhoto, 'faces_checked'>,
  faces: Pick<PhotoFace, 'person_id' | 'identity' | 'confirmed'>[],
  persons: Map<string, TaggablePerson>,
): UseState[] {
  const confirmed = faces.filter(f => f.confirmed)
  const unknown = confirmed.filter(f => f.identity === 'unknown').length
  const open = !photo.faces_checked || faces.some(f => !f.confirmed)
  return (Object.keys(USES) as Use[]).map(use => {
    const without = confirmed.filter(f => f.identity === 'person' && f.person_id).map(f => persons.get(f.person_id!)).filter((p): p is TaggablePerson => !!p && !consentFor(p, use))
    if (without.length > 0) {
      return { use, ok: false, reason: `${names(without)} ohne Erlaubnis` }
    }
    if (unknown > 0) {
      return { use, ok: false, reason: 'unbekannte Person' }
    }
    return open ? { use, ok: null, reason: 'noch nicht fertig markiert' } : { use, ok: true, reason: '' }
  })
}

export const TONES: Record<PublicTone, { color: string, icon: string, label: string }> = {
  public: { color: 'success', icon: 'mdi-earth', label: 'Öffentlich' },
  ready: { color: 'info', icon: 'mdi-earth-arrow-right', label: 'Bereit' },
  blocked: { color: 'error', icon: 'mdi-earth-off', label: 'Nicht öffentlich' },
  open: { color: 'grey', icon: 'mdi-account-question-outline', label: 'Noch offen' },
}

const names = (list: TaggablePerson[]) => list.map(p => p.first_name).join(', ')

export function publicState (
  photo: Pick<GalleryPhoto, 'review' | 'faces_status' | 'faces_checked'>,
  galleryPublished: boolean,
  faces: Pick<PhotoFace, 'person_id' | 'identity' | 'confirmed'>[] | null,
  persons: Map<string, TaggablePerson>,
): PublicState {
  const blocking: string[] = []
  const open: string[] = []

  if (faces) {
    const tagged = faces.filter(f => f.confirmed && f.identity === 'person' && f.person_id).map(f => persons.get(f.person_id!))
    const without = tagged.filter((p): p is TaggablePerson => !!p && !p.photo_consent)
    if (without.length > 0) {
      blocking.push(`${names(without)} ${without.length === 1 ? 'hat' : 'haben'} keine Fotoerlaubnis`)
    }
    const unknown = faces.filter(f => f.confirmed && f.identity === 'unknown').length
    if (unknown > 0) {
      blocking.push(unknown === 1 ? 'Eine unbekannte Person ist zu erkennen' : `${unknown} unbekannte Personen sind zu erkennen`)
    }
    if (faces.some(f => !f.confirmed)) {
      open.push('Vorschläge der Gesichtserkennung sind noch nicht bestätigt')
    }
  }
  if (!photo.faces_checked) {
    open.push('Personen sind noch nicht fertig markiert')
  }
  // the database decides; the words above never claim more (e.g. while the tags are still loading)
  if (photo.faces_status === 'unconsented' && blocking.length === 0) {
    blocking.push('Jemand ohne Fotoerlaubnis oder Unbekanntes ist zu erkennen')
  }
  if (photo.faces_status === 'unchecked' && open.length === 0) {
    open.push('Die Personen werden noch geprüft')
  }
  if (photo.review === 'blocked') {
    blocking.push('Das Foto ist gesperrt')
  } else if (photo.review === 'pending') {
    open.push('Das Foto ist noch nicht freigegeben')
  }

  if (blocking.length > 0) {
    return { tone: 'blocked', summary: `Nicht öffentlich: ${blocking[0]}`, reasons: [...blocking, ...open] }
  }
  if (open.length > 0) {
    return { tone: 'open', summary: `Noch nicht öffentlich: ${open[0]}`, reasons: open }
  }
  if (!galleryPublished) {
    return { tone: 'ready', summary: 'Wird öffentlich, sobald die Galerie veröffentlicht ist', reasons: ['Die Galerie ist nicht veröffentlicht'] }
  }
  return { tone: 'public', summary: 'Öffentlich sichtbar', reasons: [] }
}

export function personName (p: Pick<TaggablePerson, 'first_name' | 'last_name' | 'nickname'>): string {
  return `${p.first_name}${p.nickname ? ` „${p.nickname}“` : ''} ${p.last_name}`
}
