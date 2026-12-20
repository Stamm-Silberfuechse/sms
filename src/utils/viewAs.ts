// "Rollentausch": an administrator looks at the app as another role for a while (#191). The choice lives in this tab
// (sessionStorage) and goes along with every request as x-sms-view-as; the database only believes a real administrator.
const KEY = 'sms-view-as'

export function viewAs (): string | null {
  try {
    return sessionStorage.getItem(KEY)
  } catch {
    return null
  }
}

/** remembers the choice (null: the own role again); the caller reloads the page so that everything is read anew */
export function setViewAs (key: string | null) {
  try {
    if (key) {
      sessionStorage.setItem(KEY, key)
    } else {
      sessionStorage.removeItem(KEY)
    }
  } catch {
    // no storage: nothing to remember
  }
}

/** headers of a request: the login's token and, while swapped, the role looked at */
export function authHeaders (token: string | null | undefined): Record<string, string> {
  const key = viewAs()
  return { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(key ? { 'x-sms-view-as': key } : {}) }
}

export const MEMBER_VIEW = 'member'
