// What the app keeps in this browser about people (last searches show names, drafts hold report and post texts). It is removed
// at logout, so the next person on a shared device doesn't see it. View settings (theme, table layout) stay.
const PERSONAL_PREFIXES = ['sms.recentSearch', 'sms-report-draft-', 'sms-feed-draft-']

export function clearPersonalLocalData (storage?: Storage) {
  try {
    const store = storage ?? localStorage
    for (const key of Object.keys(store)) {
      if (PERSONAL_PREFIXES.some(prefix => key.startsWith(prefix))) {
        store.removeItem(key)
      }
    }
  } catch {
    // no storage: nothing to remove
  }
}
