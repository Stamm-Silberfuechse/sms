// Passkey for the Fahrtenmappe (#284): a WebAuthn credential of this app on this device whose PRF extension gives the secret
// the bundles are encrypted with. It belongs to the SMS's own address (not Authentik) and is not used to sign in. Devices or
// browsers without PRF get no Fahrtenmappe: there is deliberately no PIN or other fallback.
import { fromBase64Url, PRF_INPUT, toBase64Url } from './offlineCrypto'

export class PasskeyError extends Error {}

export const UNSUPPORTED = 'Dieses Gerät oder dieser Browser kann keinen Passkey mit Schlüsselableitung (PRF). Ohne den speichert das SMS '
  + 'keine Daten für unterwegs. Es geht z. B. mit Chrome auf Android, Safari ab iOS 18 / macOS 15 oder Chrome/Edge am Computer mit '
  + 'Windows Hello bzw. Touch ID.'

interface PrfOutput { enabled?: boolean, results?: { first?: BufferSource } }
type PrfExtension = { prf?: { eval: { first: BufferSource } } }

/** 'no' when the browser surely can't, 'maybe' when only trying tells (older browsers without getClientCapabilities) */
export async function prfSupport (): Promise<'yes' | 'no' | 'maybe'> {
  if (typeof window === 'undefined' || !window.isSecureContext || !window.PublicKeyCredential) {
    return 'no'
  }
  const pkc = window.PublicKeyCredential as unknown as { getClientCapabilities?: () => Promise<Record<string, boolean>> }
  try {
    const caps = await pkc.getClientCapabilities?.()
    if (caps && 'extension:prf' in caps) {
      return caps['extension:prf'] ? 'yes' : 'no'
    }
  } catch {
    // not answered: try it
  }
  return 'maybe'
}

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))

function prfOf (credential: Credential | null): PrfOutput | undefined {
  return (credential as PublicKeyCredential | null)?.getClientExtensionResults?.()?.prf as PrfOutput | undefined
}

function asBytes (value: BufferSource): ArrayBuffer {
  if (value instanceof ArrayBuffer) {
    return value
  }
  const view = value as ArrayBufferView
  return new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice().buffer
}

function cancelled (error: unknown): PasskeyError {
  const name = (error as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'AbortError') {
    return new PasskeyError('Abgebrochen oder nicht bestätigt.')
  }
  return new PasskeyError(error instanceof Error ? error.message : String(error))
}

/** a new passkey for this login on this device; its id, and the secret when the authenticator gives it right away */
export async function createPasskey (username: string): Promise<{ credentialId: string, secret: ArrayBuffer | null }> {
  let credential: Credential | null
  try {
    credential = await navigator.credentials.create({
      publicKey: {
        rp: { name: 'SMS – Fahrtenmappe' },
        user: { id: random(16), name: username || 'SMS', displayName: `${username || 'SMS'} (Fahrtenmappe)` },
        challenge: random(32),
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
        timeout: 120_000,
        extensions: { prf: { eval: { first: PRF_INPUT } } } as PrfExtension as AuthenticationExtensionsClientInputs,
      },
    })
  } catch (error) {
    throw cancelled(error)
  }
  const prf = prfOf(credential)
  if (!credential || !prf?.enabled) {
    throw new PasskeyError(UNSUPPORTED)
  }
  const first = prf.results?.first
  return { credentialId: toBase64Url((credential as PublicKeyCredential).rawId), secret: first ? asBytes(first) : null }
}

/** the secret of the passkey (asks for fingerprint, face or device PIN) */
export async function passkeySecret (credentialId: string): Promise<ArrayBuffer> {
  let credential: Credential | null
  try {
    credential = await navigator.credentials.get({
      publicKey: {
        challenge: random(32),
        allowCredentials: [{ type: 'public-key', id: fromBase64Url(credentialId) }],
        userVerification: 'required',
        timeout: 120_000,
        extensions: { prf: { eval: { first: PRF_INPUT } } } as PrfExtension as AuthenticationExtensionsClientInputs,
      },
    })
  } catch (error) {
    throw cancelled(error)
  }
  const first = prfOf(credential)?.results?.first
  if (!first) {
    throw new PasskeyError(UNSUPPORTED)
  }
  return asBytes(first)
}

/** a short name of this device for the list in Mein Konto ("Android · Chrome") */
export function deviceName (ua = navigator.userAgent): string {
  const systems: [RegExp, string][] = [[/Android/, 'Android'], [/iPhone|iPad|iPod/, 'iPhone/iPad'], [/Mac OS X/, 'Mac'], [/Windows/, 'Windows'], [/Linux/, 'Linux']]
  const browsers: [RegExp, string][] = [[/Edg\//, 'Edge'], [/Firefox\//, 'Firefox'], [/Chrome\//, 'Chrome'], [/Safari\//, 'Safari']]
  const os = systems.find(([re]) => re.test(ua))?.[1] ?? 'Gerät'
  const browser = browsers.find(([re]) => re.test(ua))?.[1] ?? 'Browser'
  return `${os} · ${browser}`
}
