// The introduction (issue #121): a short guided tour. Which steps and tasks a login
// gets follows from what it may do (the same rules as the navigation), several roles add up. Only the content lives here; the state
// (done/skipped per login) is in the database (table onboarding), the drawing in TourOverlay.
import type { Permission } from '@/types/db'
import { adminPages, mainPages } from '@/utils/navigation'

interface TourSession {
  can: (p: Permission) => boolean
  isLeader: boolean
  persons: unknown[]
}

export interface TourStep {
  id: string
  title: string
  text: string
  /** CSS selector of the element to point at; without it the step is a centered card */
  target?: string
  /** the target sits in the navigation (the drawer is opened on a phone) */
  drawer?: boolean
}

const nav = (tour: string) => `[data-tour="${tour}"]`

/** the steps of the tour for this login, in order: the navigation steps follow the side bar from top to bottom (#52) */
export function tourSteps (session: TourSession): TourStep[] {
  const family = session.persons.length > 0
  const seesMembers = session.can('persons.read') || session.isLeader
  // what each entry of the side bar says; entries without a text here are left out of the tour
  const texts: Record<string, { title: string, text: string }> = {
    people: {
      title: seesMembers ? 'Mitglieder' : 'Gruppen',
      text: seesMembers
        ? 'Personen, Haushalte, Gruppen und Listen. Mit den Reitern oben wechselst du zwischen ihnen.'
        : (family
            ? 'Die Gruppen deiner Kinder und wer dort dabei ist.'
            : 'Deine Gruppe mit allen, die dazugehören.'),
    },
    ledger: {
      title: 'Kassenbuch',
      text: 'Buchungen, Belege, Beiträge und Lastschriften, Auslagen und der Kassenbericht an einem Ort.',
    },
    calendar: {
      title: 'Kalender',
      text: session.isLeader || session.can('events.write')
        ? 'Alle Termine. Als Leitung trägst du hier nach dem Termin die Anwesenheit ein.'
        : (family
            ? 'Alle Termine. Öffne einen Termin, um dich oder dein Kind anzumelden.'
            : 'Alle Termine. Öffne einen Termin, um dich anzumelden.'),
    },
    fundsachen: {
      title: 'Fundsachen',
      text: 'Etwas liegen geblieben oder gefunden? Hier steht es mit Foto, und du kannst eigene Fundsachen melden.',
    },
    galleries: {
      title: 'Chronik',
      text: 'Fotos und Berichte vergangener Fahrten und Lager, nach Jahren geordnet.',
    },
    mails: {
      title: 'Mails',
      text: 'Rundmails an Gruppen schreiben; eine Freigabe ist nötig, bevor sie rausgehen.',
    },
  }
  const navStep = (tour: string, entry: { title: string, text: string }): TourStep => ({ id: tour, ...entry, target: nav(tour), drawer: true })
  const steps: Array<TourStep | false> = [
    {
      id: 'welcome',
      title: 'Willkommen!',
      text: 'In wenigen Schritten zeigen wir dir, wo du was findest. Du kannst jederzeit abbrechen; unter Einstellungen startest du die Einführung neu.',
    },
    {
      id: 'search',
      title: 'Suchen und springen',
      text: 'Mit der Suche findest du Mitglieder und Seiten. Am Computer öffnest du sie auch mit Strg K oder „/“; „?“ zeigt alle Tastenkürzel.',
      target: '[data-test="search-button"]',
    },
    // the main entries in the order of the side bar
    ...mainPages(session).filter(i => texts[i.tour]).map(i => navStep(i.tour, texts[i.tour]!)),
    // then its lower part, also from top to bottom
    adminPages(session).length > 0 && navStep('admin', {
      title: 'Verwaltung',
      text: 'Zugänge und Rollen, Organisation, Dateien, Datenschutz und alles, was die Installation einstellt.',
    }),
    navStep('account', {
      title: 'Mein Konto',
      text: family
        ? 'Name, E-Mail-Adresse, Passwort und zweiter Faktor, deine Benachrichtigungen – und im Reiter „Verlauf“, was du und deine Kinder bisher erlebt haben.'
        : 'Name, E-Mail-Adresse, Passwort und zweiter Faktor – und welche Benachrichtigungen du bekommen möchtest.',
    }),
    {
      id: 'done',
      title: 'Das war’s',
      text: 'Unter Einstellungen kannst du die Einführung jederzeit wiederholen.',
    },
  ]
  return steps.filter((s): s is TourStep => s !== false)
}
