// Single frames of stored videos (#70), cut by ffmpeg on the server: the poster of a video the browser could not decode
// (e.g. HEVC from an iPhone in Chrome) and the pictures of the timeline when someone picks the cover. ffmpeg reads the
// video straight from Storage with range requests, so only the part around the frame is fetched, never the whole file.
// At most `parallel` ffmpeg processes run at a time (memory: a 4K frame needs some 100 MB while it is decoded).
import { spawn } from 'node:child_process'
import sharp from 'sharp'

/** the arguments for one JPEG frame at `at` seconds, at most `size` px on the longer side (rotation applied, never enlarged) */
export function frameArgs ({ url, headers, at, size }) {
  const fit = `scale='if(gte(iw,ih),min(${size},iw),-2)':'if(gte(iw,ih),-2,min(${size},ih))'`
  return [
    '-hide_banner', '-loglevel', 'error', '-nostdin',
    '-threads', '2',
    '-headers', Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join(''),
    '-ss', String(Math.max(0, at)),
    '-i', url,
    '-frames:v', '1', '-an',
    '-vf', fit,
    '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '3',
    'pipe:1',
  ]
}

/** the arguments for the length of a video (seconds, from the container) */
export function probeArgs ({ url, headers }) {
  return [
    '-hide_banner', '-loglevel', 'error',
    '-headers', Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join(''),
    '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1',
    url,
  ]
}

/** runs a program and returns what it wrote, or throws with its error text (killed after `timeout` ms) */
export function run (command, args, { timeout = 30_000, limit = 20 * 1024 * 1024, spawnImpl = spawn } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawnImpl(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const out = []
    let size = 0
    let err = ''
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout)
    child.stdout.on('data', chunk => {
      size += chunk.length
      if (size > limit) {
        child.kill('SIGKILL')
      } else {
        out.push(chunk)
      }
    })
    child.stderr.on('data', chunk => {
      err = (err + chunk).slice(-2000)
    })
    child.on('error', error => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', code => {
      clearTimeout(timer)
      if (code === 0) {
        resolve(Buffer.concat(out))
      } else {
        reject(new Error(`${command} ${code ?? 'killed'}: ${err.trim().split('\n').at(-1) ?? ''}`))
      }
    })
  })
}

/** at most `n` at a time, the rest wait in order */
export function limiter (n) {
  let active = 0
  const waiting = []
  const next = () => {
    if (active < n && waiting.length > 0) {
      active++
      waiting.shift()()
    }
  }
  return async fn => {
    await new Promise(resolve => {
      waiting.push(resolve)
      next()
    })
    try {
      return await fn()
    } finally {
      active--
      next()
    }
  }
}

export function createFrames ({ storageUrl, serviceKey, ffmpeg = 'ffmpeg', ffprobe = 'ffprobe', parallel = 2, exec = run }) {
  const headers = { authorization: `Bearer ${serviceKey}`, apikey: serviceKey }
  const source = path => `${storageUrl}/object/gallery/${path.split('/').map(part => encodeURIComponent(part)).join('/')}`
  const queue = limiter(parallel)

  async function duration (path) {
    const out = await queue(() => exec(ffprobe, probeArgs({ url: source(path), headers }), { timeout: 20_000 }))
    const seconds = Number.parseFloat(String(out).trim())
    return Number.isFinite(seconds) && seconds > 0 ? seconds : null
  }

  /** a JPEG of the frame at `at` s; past the end (or a broken spot) the first frame instead */
  async function frame (path, at, size) {
    const cut = t => queue(() => exec(ffmpeg, frameArgs({ url: source(path), headers, at: t, size })))
    let jpeg = await cut(at)
    if (jpeg.length === 0 && at > 0) {
      jpeg = await cut(0)
    }
    if (jpeg.length === 0) {
      throw new Error('no frame')
    }
    return jpeg
  }

  /** the two poster copies of a video (1024 px and 480 px, like a photo's) from the frame at `at` s, and its size */
  async function poster (path, at) {
    const jpeg = await frame(path, at, 1024)
    const image = sharp(jpeg)
    const { width, height } = await image.metadata()
    const [medium, thumb] = await Promise.all([
      image.clone().jpeg({ quality: 80 }).toBuffer(),
      image.clone().resize(480, 480, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 75 }).toBuffer(),
    ])
    return { medium, thumb, width, height }
  }

  return { duration, frame, poster }
}
