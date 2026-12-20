// Live feed: how the photos of a post are laid out, and when an event counts as running.

export interface PhotoLayout {
  /** how many photos are shown */
  shown: number
  /** more photos than shown: "+N" on the last tile */
  more: number
  kind: 'none' | 'single' | 'pair' | 'trio' | 'quad'
}

/** 1 photo full width, 2 side by side, 3 one big and two small, 4 or more in a 2x2 grid with "+N" */
export function photoLayout (count: number): PhotoLayout {
  if (count <= 0) {
    return { shown: 0, more: 0, kind: 'none' }
  }
  const kind = (['single', 'pair', 'trio'] as const)[count - 1] ?? 'quad'
  const shown = Math.min(count, 4)
  return { shown, more: count - shown, kind }
}

/** from the start until a day after the last day: when the feed is the thing to look at */
export function isRunning (event: { starts_at: string, ends_at: string | null }, now = new Date()): boolean {
  const start = new Date(event.starts_at).getTime()
  const end = new Date(event.ends_at ?? event.starts_at).getTime() + 86_400_000
  return start <= now.getTime() && now.getTime() <= end
}

/** ended less than `days` days ago (or still running) */
export function isRecent (event: { starts_at: string, ends_at: string | null }, days = 3, now = new Date()): boolean {
  const end = new Date(event.ends_at ?? event.starts_at).getTime()
  return new Date(event.starts_at).getTime() <= now.getTime() && now.getTime() - end < days * 86_400_000
}
