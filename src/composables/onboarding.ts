// State of the introduction (#121): the guided tour. Done/skipped is kept per login and organization in the
// database (table onboarding), so it follows the person to every device. The content is in utils/tour.ts.
import { computed, ref } from 'vue'
import { supabase } from '@/plugins/supabase'
import { useSessionStore } from '@/stores/session'
import { tourSteps } from '@/utils/tour'

type Status = 'done' | 'skipped'

/** set by tests (and nobody else) to keep the offer from covering the page */
const NO_OFFER_KEY = 'sms-no-tour'
/** "Später": ask again at the next sign-in, not on every page */
const LATER_KEY = 'sms-tour-later'

const rows = ref<Record<string, Status>>({})
const loadedFor = ref('')
/** index of the running tour step; -1 = no tour */
const index = ref(-1)
const offering = ref(false)

function flag (key: string, value?: boolean): boolean {
  try {
    if (value === undefined) {
      return sessionStorage.getItem(key) !== null
    }
    if (value) {
      sessionStorage.setItem(key, '1')
    } else {
      sessionStorage.removeItem(key)
    }
  } catch {
    // no storage: the offer simply shows again
  }
  return value ?? false
}

export function useOnboarding () {
  const session = useSessionStore()
  const steps = computed(() => tourSteps(session))
  const step = computed(() => (index.value >= 0 ? steps.value[index.value] ?? null : null))

  async function load () {
    const org = session.org
    if (!org || !session.me) {
      return
    }
    const { data } = await supabase.from('onboarding').select('key, status').eq('organization_id', org.id)
    rows.value = Object.fromEntries((data ?? []).map((r: { key: string, status: Status }) => [r.key, r.status]))
    loadedFor.value = org.id
    // offered once per login: at the first sign-in, and again after "Später"
    if (!rows.value.tour && !flag(NO_OFFER_KEY) && !flag(LATER_KEY)) {
      offering.value = true
    }
  }

  async function save (key: string, status: Status | null) {
    const org = session.org
    if (!org || !session.me) {
      return
    }
    if (status) {
      rows.value = { ...rows.value, [key]: status }
      await supabase.from('onboarding').upsert({
        account_id: session.me.account_id, organization_id: org.id, key, status, updated_at: new Date().toISOString(),
      })
    } else {
      const { [key]: _gone, ...rest } = rows.value
      rows.value = rest
      await supabase.from('onboarding').delete().eq('organization_id', org.id).eq('key', key)
    }
  }

  function start () {
    offering.value = false
    index.value = 0
  }

  function later () {
    offering.value = false
    flag(LATER_KEY, true)
  }

  function next () {
    if (index.value >= steps.value.length - 1) {
      void end('done')
    } else {
      index.value++
    }
  }

  function back () {
    index.value = Math.max(0, index.value - 1)
  }

  /** closes the tour (or the offer): done at the last step, skipped when cancelled */
  async function end (status: Status) {
    index.value = -1
    offering.value = false
    await save('tour', status)
  }

  /** "Einführung wiederholen": forgets everything and starts the tour */
  async function repeat () {
    const org = session.org
    if (!org) {
      return
    }
    rows.value = {}
    await supabase.from('onboarding').delete().eq('organization_id', org.id)
    start()
  }

  return { rows, loadedFor, index, offering, step, steps, load, start, later, next, back, end, repeat, save }
}
