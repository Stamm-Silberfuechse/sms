// Where a click on a push notification leads. The address comes from the notification, so only addresses of this app count;
// anything else (another site, a bad value) leads to the start page.
// id: the notification in the notification center (#273); the app marks it as read when it opens the page (query n).
export function pushTarget (raw: unknown, origin: string, id?: unknown): string {
  try {
    const url = new URL(typeof raw === 'string' && raw !== '' ? raw : '/', origin)
    if (url.origin !== origin) {
      return `${origin}/`
    }
    if (typeof id === 'string' && /^[\da-f-]{36}$/i.test(id)) {
      url.searchParams.set('n', id)
    }
    return url.href
  } catch {
    return `${origin}/`
  }
}
