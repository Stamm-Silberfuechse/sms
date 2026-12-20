// The storage gateway: an rclone container (remote control API) that offers Storage an S3 server and keeps the files wherever the
// organization chose (this server, S3, Nextcloud/WebDAV, Google Drive). sms-api tells it what to serve; credentials only pass through
// this internal connection.
export class GatewayError extends Error {}

export function createGateway ({ url, user, pass, fetchImpl = fetch, timeoutMs = 60_000 }) {
  const auth = `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`

  /** one call of the remote control API; `params` as JSON */
  async function call (path, params = {}) {
    let res
    try {
      res = await fetchImpl(`${url.replace(/\/$/, '')}/${path}`, {
        method: 'POST',
        headers: { 'authorization': auth, 'content-type': 'application/json' },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch {
      throw new GatewayError('Der Speicher-Dienst (Gateway) ist nicht erreichbar.')
    }
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new GatewayError(String(data.error ?? `Fehler ${res.status}`))
    }
    return data
  }

  return {
    call,
    /** (re)creates a remote; secrets in `parameters` are obscured by rclone itself */
    async setRemote (name, type, parameters) {
      await call('config/delete', { name }).catch(() => {})
      await call('config/create', { name, type, parameters, opt: { obscure: true, nonInteractive: true } })
    },
    deleteRemote: name => call('config/delete', { name }).catch(() => {}),
    mkdir: (fs, remote) => call('operations/mkdir', { fs, remote }),
    list: (fs, remote = '') => call('operations/list', { fs, remote }),
    purge: (fs, remote) => call('operations/purge', { fs, remote }),
    size: fs => call('operations/size', { fs }),
    serveList: async () => (await call('serve/list')).list ?? [],
    serveStop: id => call('serve/stop', { id }),
    serveStart: params => call('serve/start', params),
    /** starts a copy in the background: its job id */
    async copyAsync (srcFs, dstFs) {
      return (await call('sync/copy', { srcFs, dstFs, _async: true, createEmptySrcDirs: false })).jobid
    },
    copy: (srcFs, dstFs) => call('sync/copy', { srcFs, dstFs }),
    jobStatus: jobid => call('job/status', { jobid }),
    stats: group => call('core/stats', { group }),
    stopJob: jobid => call('job/stop', { jobid }),
    ping: () => call('core/version'),
  }
}
