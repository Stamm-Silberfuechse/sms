export class HttpError extends Error {
  /** reason: a machine-readable code for the app (e.g. mfa_required), sent next to the message */
  constructor (status, message, reason = undefined) {
    super(message)
    this.status = status
    this.reason = reason
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** throws 403 unless the user (claims) has the permission in the organization (400 without a valid organization id, not a database error) */
export async function requirePermission (db, claims, organizationId, ...permissions) {
  if (typeof organizationId !== 'string' || !UUID.test(organizationId)) {
    throw new HttpError(400, 'Ungültige Anfrage: die Organisation fehlt.')
  }
  const allowed = await db.asUser(claims, async tx => {
    for (const p of permissions) {
      const [{ ok }] = await tx`select app.can(${organizationId}::uuid, ${p}) as ok`
      if (ok) {
        return true
      }
    }
    return false
  })
  if (!allowed) {
    throw new HttpError(403, 'Dafür fehlt dir die Berechtigung.')
  }
}

/** only a platform administrator (a superuser in Authentik, claim sms.admin): things that concern the whole installation, not one organization */
export async function requirePlatformAdmin (db, claims) {
  const ok = await db.asUser(claims, async tx => {
    const [{ admin }] = await tx`select app.is_platform_admin() as admin`
    return admin === true
  })
  if (!ok) {
    throw new HttpError(403, 'Das darf nur die Plattform-Administration.')
  }
}
