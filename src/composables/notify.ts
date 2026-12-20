// One way to give feedback after writes: Vuetify's snackbar queue (rendered once in App.vue).
//   const notify = useNotify(); notify.success('Gespeichert'); notify.error(describeError(error))
import { ref } from 'vue'

export interface Notification {
  text: string
  color: 'success' | 'error' | 'info' | 'warning'
  timeout: number
}

export const notifications = ref<Notification[]>([])

export function useNotify () {
  const push = (color: Notification['color'], text: string, timeout = 3000) =>
    notifications.value.push({ text, color, timeout })
  return {
    success: (text: string) => push('success', text),
    info: (text: string) => push('info', text),
    // errors stay a little longer, they usually need reading
    error: (text: string) => push('error', text, 6000),
  }
}
