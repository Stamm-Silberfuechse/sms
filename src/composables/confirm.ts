// Confirmation before destructive actions, rendered once by ConfirmDialog.vue in App.vue.
//   if (!(await confirm({ title: "Gruppe 'Falken' löschen", text: 'Bist du sicher?' }))) return
import { ref } from 'vue'

export interface ConfirmRequest {
  title: string
  text?: string
  /** label of the confirming button, default "Löschen" */
  action?: string
}

export const pending = ref<(ConfirmRequest & { resolve: (ok: boolean) => void }) | null>(null)

export function confirm (request: ConfirmRequest): Promise<boolean> {
  pending.value?.resolve(false)
  return new Promise(resolve => {
    pending.value = { ...request, resolve }
  })
}
