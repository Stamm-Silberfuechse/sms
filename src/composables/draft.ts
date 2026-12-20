// The form state of an edit dialog. It is rebuilt from the stored record whenever the dialog opens and
// whenever the record changes while the dialog is closed or untouched, so a record that finishes loading
// after the dialog was opened still fills the form (and unsaved input is never overwritten).
import { computed, type Ref, ref, watch } from 'vue'

/** a plain copy of stored data; reactive proxies can't go through structuredClone */
export function snapshot<T> (value: T): T {
  // JSON on purpose: structuredClone throws a DataCloneError on nested reactive proxies
  // eslint-disable-next-line unicorn/prefer-structured-clone
  return value === undefined ? value : JSON.parse(JSON.stringify(value))
}

export function useDraft<S, D extends object> (open: Ref<boolean>, source: () => S, build: (stored: S) => D) {
  const draft = ref(build(snapshot(source()))) as Ref<D>
  const fingerprint = () => JSON.stringify(draft.value)
  let baseline = fingerprint()
  const dirty = computed(() => fingerprint() !== baseline)

  function reset () {
    draft.value = build(snapshot(source()))
    baseline = fingerprint()
  }

  watch(source, () => {
    if (!open.value || !dirty.value) {
      reset()
    }
  }, { deep: true })

  return { draft, reset, dirty }
}
