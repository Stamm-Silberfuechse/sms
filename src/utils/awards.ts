// Awards (Halstücher): the highest stage someone has, labels.
import type { AwardStage, AwardTrack, PersonAward } from '@/types/db'

/** the stage furthest along (tracks and stages are sorted: later = higher) */
export function currentStage (awards: Pick<PersonAward, 'stage'>[], stages: AwardStage[]): AwardStage | null {
  const held = new Set(awards.map(a => a.stage))
  return stages.filter(s => held.has(s.key)).toSorted((a, b) => b.sort - a.sort)[0] ?? null
}

export function stageLabel (stage: AwardStage | undefined, track: AwardTrack | undefined): string {
  return stage ? `${stage.name}${track ? ` (${track.name})` : ''}` : 'Unbekannte Stufe'
}
