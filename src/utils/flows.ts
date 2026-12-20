// Authentik's flows in the app's own design (#97): the app shows the steps ("challenges") that sms-api passes through
// (deploy/api/src/flows.js), with its own forms and German texts. Pure helpers and the API calls; the screens are in components/flow.
import { api } from '@/utils/api'

export interface FlowError { string: string, code?: string }
export interface Challenge {
  [key: string]: unknown
  component: string
  title?: string
  response_errors?: Record<string, FlowError[]>
}
export interface FlowState { id: string, unlocked: boolean, challenge: Challenge | null }

export interface PromptField {
  field_key: string
  label: string
  type: string
  required: boolean
  placeholder: string
  initial_value: unknown
  sub_text: string
  choices: string[] | null
  order: number
}

export type AccountFlow = 'profile' | 'password' | 'totp' | 'static'
export type PublicFlow = 'registration' | 'recovery' | 'invitation'

export interface Device { kind: 'totp' | 'webauthn' | 'static' | '', pk: string, name: string, created: string, last_used: string | null }

const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) })

/** the person's own security page: asks for the password first */
export const accountFlows = {
  open: () => api<FlowState>('/account/security', { method: 'POST' }),
  step: (id: string, answer: Record<string, unknown>) => api<FlowState>(`/account/security/${id}/step`, json(answer)),
  start: (id: string, flow: AccountFlow) => api<FlowState>(`/account/security/${id}/flow`, json({ flow })),
  devices: (id: string) => api<{ devices: Device[] }>(`/account/security/${id}/devices`).then(r => r.devices),
  removeDevice: (id: string, device: Device) => api<object>(`/account/security/${id}/devices/${device.kind}/${device.pk}`, { method: 'DELETE' }),
  close: (id: string) => api<object>(`/account/security/${id}`, { method: 'DELETE' }).catch(() => ({})),
}

/** registration, password reset and invitation, without a login */
export const publicFlows = {
  open: (flow: PublicFlow, token?: string) => api<FlowState>('/public/flows', json({ flow, token })),
  step: (id: string, answer: Record<string, unknown>) => api<FlowState>(`/public/flows/${id}/step`, json(answer)),
  close: (id: string) => api<object>(`/public/flows/${id}`, { method: 'DELETE' }).catch(() => ({})),
}

// A security key (WebAuthn) belongs to the address it was set up at (auth.…): the browser refuses it on this app's address, so it is
// set up and used at Authentik only; here it can be listed and removed.
// Authentik's own prompts come with English labels; our own flows already have German ones
const ENGLISH_LABELS: Record<string, string> = {
  'Username': 'Benutzername',
  'Name': 'Name',
  'Email': 'E-Mail-Adresse',
  'Password': 'Neues Passwort',
  'Password (repeat)': 'Neues Passwort wiederholen',
}

export function fieldLabel (field: Pick<PromptField, 'label' | 'field_key'>): string {
  return ENGLISH_LABELS[field.label] ?? field.label
}

/** the fields of a prompt step in their order; hidden ones (and the user name, kept equal to the e-mail address) are not shown */
export function promptFields (challenge: Challenge): PromptField[] {
  const fields = (challenge.fields as PromptField[] | undefined) ?? []
  return fields.toSorted((a, b) => a.order - b.order)
}

export function isShown (field: PromptField): boolean {
  return !['hidden', 'ak-locale'].includes(field.type) && field.field_key !== 'username'
}

export function initialValues (fields: PromptField[]): Record<string, unknown> {
  return Object.fromEntries(fields.filter(f => !['static', 'alert_info', 'alert_warning', 'separator'].includes(f.type)).map(f => [
    f.field_key,
    f.type === 'ak-locale' ? (f.initial_value || 'de') : (f.initial_value ?? (f.type === 'checkbox' ? false : '')),
  ]))
}

/**
 * The answer of a prompt step. Logins here are the e-mail address, so the (internal) user name follows the address,
 * as the registration flow does it.
 */
export function promptAnswer (challenge: Challenge, values: Record<string, unknown>): Record<string, unknown> {
  const answer: Record<string, unknown> = { ...values, component: challenge.component }
  if ('username' in values && typeof values.email === 'string') {
    answer.username = values.email.trim()
  }
  if (typeof answer.email === 'string') {
    answer.email = answer.email.trim()
  }
  return answer
}

/** the messages Authentik gave for one field of the answer (or for the whole step) */
export function errorsFor (challenge: Challenge | null, key: string): string[] {
  return (challenge?.response_errors?.[key] ?? []).map(e => e.string)
}

/** every message that belongs to no field shown, so nothing gets lost */
export function otherErrors (challenge: Challenge | null, shownKeys: string[]): string[] {
  return Object.entries(challenge?.response_errors ?? {}).filter(([key]) => !shownKeys.includes(key)).flatMap(([, list]) => list.map(e => e.string))
}

/** the secret of an otpauth:// address, shown for typing it in by hand */
export function otpSecret (url: string): string {
  try {
    return new URL(url).searchParams.get('secret') ?? ''
  } catch {
    return ''
  }
}

export const DEVICE_KINDS: Record<string, { label: string, icon: string }> = {
  totp: { label: 'Authenticator-App', icon: 'mdi-cellphone-key' },
  webauthn: { label: 'Sicherheitsschlüssel', icon: 'mdi-usb-flash-drive-outline' },
  static: { label: 'Wiederherstellungscodes', icon: 'mdi-format-list-numbered' },
}

export function deviceKind (kind: string): { label: string, icon: string } {
  return DEVICE_KINDS[kind] ?? { label: 'Zweiter Faktor', icon: 'mdi-shield-key-outline' }
}

/** how a device class of the second-factor check is called when it is asked for */
export const CHECK_CLASSES: Record<string, { label: string, icon: string }> = {
  totp: { label: 'Code der Authenticator-App', icon: 'mdi-cellphone-key' },
  static: { label: 'Wiederherstellungscode', icon: 'mdi-format-list-numbered' },
}

interface DeviceChallenge { device_class: string, device_uid: string, challenge: Record<string, unknown> }
export function deviceChallenges (challenge: Challenge): DeviceChallenge[] {
  const order = Object.keys(CHECK_CLASSES)
  return ((challenge.device_challenges as DeviceChallenge[] | undefined) ?? [])
    .filter(d => d.device_class in CHECK_CLASSES)
    .toSorted((a, b) => order.indexOf(a.device_class) - order.indexOf(b.device_class))
}
