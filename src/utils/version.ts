// Versions: <year>.<month>.<day>+<iteration of the day>, e.g. 2026.10.22+3 (scripts/version.sh). `base` is the date, `build` the
// iteration; the commit comes along for bug reports.

export interface VersionInfo { base: string, build: string, commit: string }

export const appVersion: VersionInfo = __SMS_VERSION__

export function versionLabel (v: Pick<VersionInfo, 'base' | 'build'>): string {
  return v.build ? `${v.base}+${v.build}` : v.base
}

/** "2026.10.22" -> that day (local midnight), or null for something that isn't a date version */
export function versionDate (base: string): Date | null {
  const m = /^(\d{4})\.(\d{1,2})\.(\d{1,2})$/.exec(base)
  return m ? new Date(+m[1]!, +m[2]! - 1, +m[3]!) : null
}
