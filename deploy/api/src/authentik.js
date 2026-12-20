// Authentik API as the platform's service account (sms-platform-dev). It can view users, create
// invitations and change the members of the SMS role groups, nothing else (see sms-admin.py).
export class AuthentikError extends Error {
  constructor (status, message) {
    super(message)
    this.status = status
  }
}

export function createAuthentik ({ url, token, invitationFlow = 'sms-invitation', appUrl = '' }) {
  const base = `${url.replace(/\/$/, '')}/api/v3`
  let flowPk = null

  async function call (method, path, body) {
    const res = await fetch(base + path, {
      method,
      headers: { 'authorization': `Bearer ${token}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!res.ok) {
      throw new AuthentikError(res.status, `Authentik ${method} ${path}: ${res.status} ${(await res.text()).slice(0, 200)}`)
    }
    return res.status === 204 ? null : res.json()
  }

  const query = params => new URLSearchParams(params).toString()

  return {
    configured: Boolean(url && token),

    async userByUuid (uuid) {
      return (await call('GET', `/core/users/?${query({ uuid })}`)).results[0] ?? null
    },

    /** Authentik's administrators (superusers): they approve registrations, too */
    async superusers () {
      return (await call('GET', `/core/users/?${query({ is_superuser: true, page_size: 100 })}`)).results.filter(u => u.is_active !== false && !u.type?.includes('service_account'))
    },

    /** exact, case-insensitive match on the email */
    async userByEmail (email) {
      const wanted = email.trim().toLowerCase()
      const { results } = await call('GET', `/core/users/?${query({ search: wanted, page_size: 50 })}`)
      return results.find(u => (u.email ?? '').toLowerCase() === wanted && u.type !== 'service_account') ?? null
    },

    /**
     * members of a group: [{ pk, uuid, name, email, is_active, last_login }]. Through the user list:
     * the group's own member list (users_obj) has no uuid.
     */
    async groupMembers (groupPk) {
      const out = []
      for (let page = 1; page;) {
        const res = await call('GET', `/core/users/?${query({ groups_by_pk: groupPk, page_size: 200, page, include_groups: false })}`)
        out.push(...res.results)
        page = res.pagination?.next || 0
      }
      return out
    },

    /** one user by primary key, or null */
    async userByPk (pk) {
      try {
        return await call('GET', `/core/users/${pk}/`)
      } catch (error) {
        if (error instanceof AuthentikError && error.status === 404) {
          return null
        }
        throw error
      }
    },

    /** a group by exact name, or null */
    async groupByName (name) {
      return (await call('GET', `/core/groups/?${query({ name, include_users: false, page_size: 5 })}`)).results.find(g => g.name === name) ?? null
    },

    sessionsOf: async username => (await call('GET', `/core/authenticated_sessions/?${query({ user__username: username, page_size: 200 })}`)).results,
    endSession: uuid => call('DELETE', `/core/authenticated_sessions/${uuid}/`),

    /** second factors (TOTP, WebAuthn, recovery codes ...) */
    devicesOf: pk => call('GET', `/authenticators/admin/all/?${query({ user: pk })}`),
    deleteDevice (device) {
      const kind = /authenticator_([a-z]+)\./.exec(device.meta_model_name ?? '')?.[1]
      if (!kind) {
        throw new AuthentikError(500, `unknown device type ${device.meta_model_name}`)
      }
      return call('DELETE', `/authenticators/admin/${kind}/${device.pk}/`)
    },

    addToGroup: (groupPk, userPk) => call('POST', `/core/groups/${groupPk}/add_user/`, { pk: userPk }),
    removeFromGroup: (groupPk, userPk) => call('POST', `/core/groups/${groupPk}/remove_user/`, { pk: userPk }),

    /** a single-use invitation into the sms-invitation flow; returns { pk, link } (the link opens the app's own invitation page when appUrl is set) */
    async createInvitation ({ email, name, ref, days = 14 }) {
      if (!flowPk) {
        flowPk = (await call('GET', `/flows/instances/?${query({ slug: invitationFlow })}`)).results[0]?.pk
        if (!flowPk) {
          throw new AuthentikError(500, `Authentik flow ${invitationFlow} not found`)
        }
      }
      const expires = new Date(Date.now() + days * 24 * 3600 * 1000)
      const invitation = await call('POST', '/stages/invitation/invitations/', {
        name: `sms-${email.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${Date.now()}`.slice(0, 50),
        flow: flowPk,
        single_use: true,
        expires: expires.toISOString(),
        // `ref` (the id of our own invitation row) ends up in the new user's attributes and from there in the token (claim sms_inv):
        // the first sign-in is linked to the person by it, never by the e-mail address (#228)
        fixed_data: { email, name, 'attributes.sms_invitation': ref },
      })
      return { pk: invitation.pk, expires, link: appUrl ? `${appUrl}/einladung/${invitation.pk}` : `${url.replace(/\/$/, '')}/if/flow/${invitationFlow}/?itoken=${invitation.pk}` }
    },

    async deleteInvitation (pk) {
      try {
        await call('DELETE', `/stages/invitation/invitations/${pk}/`)
      } catch (error) {
        // already used or expired and cleaned up: fine
        if (!(error instanceof AuthentikError) || error.status !== 404) {
          throw error
        }
      }
    },
  }
}
