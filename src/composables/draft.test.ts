import { describe, expect, it } from 'vitest'
import { nextTick, reactive, ref } from 'vue'
import { snapshot, useDraft } from './draft'

interface Rec { title: string, tags: string[] }
const build = (r: Rec | undefined) => ({ title: r?.title ?? '', tags: [...(r?.tags ?? [])] })

describe('useDraft', () => {
  it('copies nested reactive data (structuredClone would throw)', () => {
    const rec = reactive({ title: 'A', tags: ['x'] })
    expect(() => structuredClone(rec.tags)).toThrow()
    expect(snapshot(rec.tags)).toEqual(['x'])
    const open = ref(false)
    const { draft } = useDraft(open, () => rec, build)
    expect(draft.value).toEqual({ title: 'A', tags: ['x'] })
  })

  it('fills the form when the record arrives after the dialog was opened', async () => {
    const rec = ref<Rec>()
    const open = ref(true)
    const { draft } = useDraft(open, () => rec.value, build)
    expect(draft.value.title).toBe('')
    rec.value = { title: 'Lager', tags: ['a', 'b'] }
    await nextTick()
    expect(draft.value).toEqual({ title: 'Lager', tags: ['a', 'b'] })
  })

  it('keeps unsaved input when the record changes under an open dialog', async () => {
    const rec = ref<Rec>({ title: 'A', tags: [] })
    const open = ref(true)
    const { draft, dirty } = useDraft(open, () => rec.value, build)
    draft.value.title = 'mine'
    expect(dirty.value).toBe(true)
    rec.value = { title: 'B', tags: [] }
    await nextTick()
    expect(draft.value.title).toBe('mine')
  })

  it('discards input on reset and follows the record while closed', async () => {
    const rec = ref<Rec>({ title: 'A', tags: [] })
    const open = ref(true)
    const { draft, reset, dirty } = useDraft(open, () => rec.value, build)
    draft.value.title = 'mine'
    reset()
    expect(draft.value.title).toBe('A')
    expect(dirty.value).toBe(false)
    open.value = false
    rec.value = { title: 'C', tags: [] }
    await nextTick()
    expect(draft.value.title).toBe('C')
  })
})
