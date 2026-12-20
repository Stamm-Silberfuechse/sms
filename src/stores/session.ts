// Who is signed in and what they may do: the result of me() plus the chosen organization.
import type { Me, MeOrganization, MePerson, Permission } from '@/types/db'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { currentUser } from '@/plugins/auth'
import { supabase } from '@/plugins/supabase'
import { setViewAs, viewAs } from '@/utils/viewAs'

export type Mode = 'self' | 'household'

const ORG_KEY = 'sms-organization'

/** set by the sign-in callback, so the next load logs the sign-in once */
export const SIGN_IN_KEY = 'sms-signed-in'

export const useSessionStore = defineStore('session', () => {
  const me = ref<Me | null>(null)
  // "Rollentausch" (administrators): may this login swap, as what does it look now, what could it choose
  const viewAsInfo = ref<{ allowed: boolean, current: string | null, options: Array<{ key: string, name: string }> }>({ allowed: false, current: null, options: [] })
  const orgId = ref<string | null>(localStorage.getItem(ORG_KEY))
  const name = ref('')
  const email = ref('')
  const accountId = ref('')

  const organizations = computed(() => me.value?.organizations ?? [])
  const org = computed<MeOrganization | null>(() =>
    organizations.value.find(o => o.id === orgId.value) ?? organizations.value[0] ?? null)
  const permissions = computed(() => new Set(org.value?.permissions))
  const ledGroups = computed(() => new Set(org.value?.led_groups))
  /** persons this login acts for in the current organization: itself first, then its children */
  const persons = computed<MePerson[]>(() =>
    (me.value?.persons ?? []).filter(p => p.organization_id === org.value?.id))
  const households = computed(() => (me.value?.households ?? []).filter(h => h.organization_id === org.value?.id))
  const selfPerson = computed(() => persons.value.find(p => p.self) ?? null)
  const isLeader = computed(() => ledGroups.value.size > 0)

  // "Ich verwalte" (Mein Konto): for myself, or for the household (me and my children). Remembered per login on this device.
  const modeKey = computed(() => `sms-mode-${me.value?.account_id ?? ''}`)
  const chosenMode = ref<Mode | null>(null)
  /** the login has other persons besides itself (children, a partner): only then there is something to choose */
  const hasOthers = computed(() => persons.value.some(p => !p.self))
  const mode = computed<Mode>(() => {
    if (!hasOthers.value) {
      return 'self'
    }
    if (chosenMode.value) {
      return chosenMode.value
    }
    try {
      return localStorage.getItem(modeKey.value) === 'self' ? 'self' : 'household'
    } catch {
      return 'household'
    }
  })
  /** the persons the app acts for right now: only the login's own person for "mich", otherwise the whole household */
  const actors = computed(() => (mode.value === 'self' ? persons.value.filter(p => p.self) : persons.value))

  function setMode (value: Mode) {
    chosenMode.value = value
    try {
      localStorage.setItem(modeKey.value, value)
    } catch {
      // not remembered, this tab still follows it
    }
  }

  function can (permission: Permission): boolean {
    return permissions.value.has(permission) || permissions.value.has('all')
  }

  function canActFor (personId: string): boolean {
    return persons.value.some(p => p.id === personId)
  }

  async function load () {
    const user = await currentUser()
    // the session just ended (e.g. the refresh token was revoked after a password change): no anonymous calls, the next
    // navigation signs in again
    if (!user) {
      return
    }
    name.value = (user?.profile.name as string | undefined) ?? ''
    accountId.value = user?.profile.sub ?? ''
    email.value = user?.profile.email ?? ''
    // keep the login mirror current (name/email for lists), then load everything else
    await supabase.rpc('sync_my_account')
    const { data, error } = await supabase.rpc('me')
    if (error) {
      throw error
    }
    me.value = data as Me
    const info = await supabase.rpc('view_as_info')
    if (info.data) {
      viewAsInfo.value = info.data as typeof viewAsInfo.value
      // a choice that no longer counts (not an administrator any more) is forgotten
      if (!viewAsInfo.value.current && viewAs()) {
        setViewAs(null)
      }
    }
    // right after signing in (AuthCallback): one entry per organization in its activity log
    let signedIn = false
    try {
      signedIn = !!sessionStorage.getItem(SIGN_IN_KEY)
      sessionStorage.removeItem(SIGN_IN_KEY)
    } catch {
      // no storage: nothing to log
    }
    if (signedIn) {
      await Promise.all(organizations.value.map(o => supabase.rpc('log_sign_in', { org: o.id })))
    }
  }

  function selectOrganization (id: string) {
    orgId.value = id
    localStorage.setItem(ORG_KEY, id)
  }

  return {
    viewAsInfo, me, org, organizations, permissions, ledGroups, persons, households, selfPerson, isLeader, name, email, accountId, mode, actors, hasOthers, setMode,
    can, canActFor, load, selectOrganization,
  }
})
