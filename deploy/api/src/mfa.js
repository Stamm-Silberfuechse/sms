// A second factor for health and bank data of others (#117). Authentik puts "mfa" into the token's amr claim when the sign-in
// had a second factor ("pwd" alone otherwise). Without it, the own data and the own household's stay open (app.can_act_for);
// everything else answers 403 with the code mfa_required, and the app offers to set one up or to sign in again.
// REQUIRE_MFA=false (platform.authentik.require_mfa in sms.config.yaml) switches the check off for an installation.
import { HttpError } from './errors.js'

export const MFA_MESSAGE = 'Für Gesundheits- und Bankdaten anderer brauchst du eine Anmeldung mit zweitem Faktor.'

export class MfaRequired extends HttpError {
  constructor () {
    super(403, MFA_MESSAGE, 'mfa_required')
  }
}

/** whether the sign-in behind these token claims had a second factor */
export function hasMfa (claims) {
  return Array.isArray(claims?.amr) && claims.amr.includes('mfa')
}

export function createMfa ({ required = true } = {}) {
  return {
    required,
    /** true when the user may see others' health and bank data as far as the second factor goes */
    ok: claims => !required || hasMfa(claims),
    /** throws MfaRequired unless ok */
    need (claims) {
      if (required && !hasMfa(claims)) {
        throw new MfaRequired()
      }
    },
  }
}
