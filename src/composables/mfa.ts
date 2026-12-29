// Health and bank data of others need a sign-in with a second factor (#117). sms-api answers 403 with the code mfa_required;
// api() then opens MfaDialog (rendered once in App.vue), which offers to set one up or to sign in again.
import { ref } from 'vue'

export const mfaPrompt = ref(false)

export function askForMfa () {
  mfaPrompt.value = true
}
