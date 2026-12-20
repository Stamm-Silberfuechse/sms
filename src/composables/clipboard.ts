import { useNotify } from './notify'

/** copy text and say so; falls back to a hint where the clipboard isn't available (http, old browsers) */
export function useClipboard () {
  const notify = useNotify()
  return {
    async copy (text: string, message = 'Kopiert') {
      try {
        await navigator.clipboard.writeText(text)
        notify.success(message)
      } catch {
        notify.info('Kopieren ging nicht – bitte markieren und selbst kopieren.')
      }
    },
  }
}
