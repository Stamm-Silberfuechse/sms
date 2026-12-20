import type { AwardStage } from '@/types/db'
import { describe, expect, it } from 'vitest'
import { currentStage, stageLabel } from './awards'

function stage (key: string, track: string, sort: number): AwardStage {
  return { organization_id: 'o', key, track, name: key, badge_color: 'red', sort }
}
const stages = [stage('jungwolf', 'orange', 101), stage('sternwolf', 'orange', 102), stage('jungpfadfinder', 'blau', 201)]

describe('awards', () => {
  it('the current stage is the one furthest along', () => {
    expect(currentStage([{ stage: 'jungwolf' }, { stage: 'jungpfadfinder' }], stages)?.key).toBe('jungpfadfinder')
    expect(currentStage([{ stage: 'sternwolf' }], stages)?.key).toBe('sternwolf')
    expect(currentStage([], stages)).toBeNull()
  })

  it('labels a stage with its Halstuch', () => {
    expect(stageLabel(stages[1], { organization_id: 'o', key: 'orange', name: 'Oranges Halstuch', color: 'orange', kind: 'halstuch', sort: 1 }))
      .toBe('sternwolf (Oranges Halstuch)')
  })
})
