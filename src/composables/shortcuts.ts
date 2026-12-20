// The global key handler: Ctrl/⌘+K and "/" open the search, "?" the shortcut list, "g" + letter jumps to a page. Pages the user may
// not open are skipped (the router guard would refuse them anyway). Nothing fires while typing in a field.
import type { Router } from 'vue-router'
import { onBeforeUnmount, onMounted } from 'vue'
import { isTyping, nextKey, SEQUENCE_TIMEOUT } from '@/utils/shortcuts'

export function useShortcuts (opts: { router: Router, allowed: () => Set<string>, search: () => void, help: () => void, plainKeysOff?: () => boolean }) {
  let typed = ''
  let timer: ReturnType<typeof setTimeout> | undefined

  function onKey (e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      opts.search()
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) {
      return
    }
    // pages with their own single-key shortcuts (the photo tagging page) keep them
    if (opts.plainKeysOff?.()) {
      return
    }
    // a dialog is open: leave the keys to it
    if (document.querySelector('.v-overlay--active')) {
      return
    }
    const step = nextKey(typed, e.key)
    typed = step.typed
    clearTimeout(timer)
    if (typed) {
      timer = setTimeout(() => {
        typed = ''
      }, SEQUENCE_TIMEOUT)
    }
    if (e.key === '/') {
      e.preventDefault()
      opts.search()
    } else if (e.key === '?') {
      opts.help()
    } else if (step.match?.route && opts.allowed().has(step.match.route)) {
      opts.router.push({ name: step.match.route })
    }
  }

  onMounted(() => window.addEventListener('keydown', onKey))
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKey)
    clearTimeout(timer)
  })
}
