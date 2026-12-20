// Which installation is this? A small badge next to the title tells testers and developers: "Beta" on the beta, "Dev" on the
// development installation; nothing in production. The stage comes from platform.deployment.stage in sms.config.yaml.
export type Stage = 'development' | 'beta' | 'staging' | 'production'

export interface StageBadge { label: string, color: string }

const BADGES: Partial<Record<Stage, StageBadge>> = {
  development: { label: 'Dev', color: 'warning' },
  beta: { label: 'Beta', color: 'primary' },
  staging: { label: 'Test', color: 'info' },
}

/** the badge for a stage, or null (production, or unknown) */
export function stageBadge (stage: string | undefined): StageBadge | null {
  return BADGES[stage as Stage] ?? null
}
