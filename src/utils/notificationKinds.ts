// Mein Konto (#63): every notification lands in the notification center; per kind the login chooses whether it also comes as a push
// and/or an e-mail. Mirrors KINDS/DEFAULTS in deploy/api/src/push.js and the check constraint of account_preferences (migration 0105):
// keys 'push:<kind>' and 'mail:<kind>', 'push' is the master switch of all pushes.

export type NotificationKind = 'tasks' | 'personal' | 'hooks' | 'feed' | 'announcement'
export type Channel = 'push' | 'mail'

export const NOTIFICATION_KINDS: Array<{ key: NotificationKind, title: string, hint: string, icon: string }> = [
  { key: 'tasks', title: 'Aufgaben für dich', hint: 'Rundmails, Buchungen und Auslagen zur Freigabe, neue Registrierungen', icon: 'mdi-clipboard-check-outline' },
  { key: 'personal', title: 'Rückmeldungen an dich', hint: 'deine Auslagen und Buchungen, Antworten auf dein Feedback', icon: 'mdi-account-check-outline' },
  { key: 'hooks', title: 'Von der Verwaltung eingerichtet', hint: 'Ereignisse wie neue Fundsachen, Anmeldungen oder Termine, die die Verwaltung für dich eingerichtet hat', icon: 'mdi-bell-ring-outline' },
  { key: 'feed', title: 'Live-Feed von Fahrten', hint: 'neue Beiträge und Fotos, wenn dein Kind unterwegs ist', icon: 'mdi-broadcast' },
  { key: 'announcement', title: 'Ankündigungen', hint: 'Ankündigungen, die als Benachrichtigung verschickt werden', icon: 'mdi-bullhorn-outline' },
]

/** on while the login chose nothing */
export const CHANNEL_DEFAULTS: Record<Channel, Record<NotificationKind, boolean>> = {
  push: { tasks: true, personal: true, hooks: true, feed: true, announcement: true },
  mail: { tasks: false, personal: false, hooks: false, feed: false, announcement: false },
}

export function preferenceKey (channel: Channel, kind: NotificationKind): string {
  return `${channel}:${kind}`
}

/** the stored choice, or the default */
export function channelOn (stored: Record<string, boolean>, channel: Channel, kind: NotificationKind): boolean {
  return stored[preferenceKey(channel, kind)] ?? CHANNEL_DEFAULTS[channel][kind]
}
