<template>
  <v-dialog
    v-model="open"
    :fullscreen="mobile"
    max-width="520"
    persistent
    scrollable
  >
    <v-card :rounded="mobile ? 0 : 'lg'">
      <v-card-item class="pt-5 px-6">
        <v-card-title class="text-headline-small text-wrap">{{ title }}</v-card-title>
        <v-card-subtitle v-if="subtitle" class="text-wrap">{{ subtitle }}</v-card-subtitle>
      </v-card-item>

      <v-card-text class="px-6 pt-4 pb-4">
        <v-progress-linear v-if="loading || busy" class="mb-2" indeterminate />

        <v-alert
          v-if="error"
          class="mb-4"
          density="comfortable"
          type="error"
          variant="tonal"
        >{{ error }}</v-alert>

        <!-- 1. confirm with the password (and second factor) -->
        <FlowRunner
          v-if="stage === 'confirm' && state?.challenge && state.challenge.component !== 'done'"
          :busy="busy"
          :challenge="state.challenge"
          submit-text="Bestätigen"
          @answer="answer"
        />

        <!-- 2. one of the flows: data, password, adding a second factor -->
        <template v-else-if="stage === 'flow' && state?.challenge && state.challenge.component !== 'done'">
          <FlowRunner :busy="busy" :challenge="state.challenge" :submit-text="submitText" @answer="answer" />
        </template>

        <!-- 3. the second factors -->
        <template v-else-if="stage === 'security'">
          <p v-if="devices.length === 0" class="text-medium-emphasis mb-4">
            Noch kein zweiter Faktor eingerichtet. Mit einem zweiten Faktor ist dein Login auch dann sicher, wenn jemand dein Passwort kennt.
          </p>

          <v-list v-else class="mb-2" lines="two">
            <v-list-item
              v-for="d in devices"
              :key="`${d.kind}-${d.pk}`"
              :prepend-icon="deviceKind(d.kind).icon"
              :subtitle="deviceSubtitle(d)"
              :title="d.name || deviceKind(d.kind).label"
            >
              <template #append>
                <v-btn
                  aria-label="Entfernen"
                  density="comfortable"
                  icon="mdi-delete-outline"
                  :loading="removing === d.pk"
                  variant="text"
                  @click="remove(d)"
                />
              </template>
            </v-list-item>
          </v-list>

          <div class="d-flex flex-column ga-2">
            <v-btn prepend-icon="mdi-cellphone-key" variant="tonal" @click="begin('totp')">Authenticator-App hinzufügen</v-btn>

            <v-btn
              :href="`${authBase}/if/user/#/settings;%7B%22page%22%3A%22page-mfa%22%7D`"
              prepend-icon="mdi-usb-flash-drive-outline"
              rel="noopener"
              target="_blank"
              variant="tonal"
            >Sicherheitsschlüssel bei Authentik einrichten</v-btn>

            <p class="text-body-small text-medium-emphasis">Ein Sicherheitsschlüssel ist an die Adresse von Authentik gebunden; der Browser erlaubt ihn nur dort.</p>
            <v-btn prepend-icon="mdi-format-list-numbered" variant="tonal" @click="begin('static')">Wiederherstellungscodes erzeugen</v-btn>
          </div>
        </template>

        <!-- 4. done -->
        <v-alert v-else-if="stage === 'done'" density="comfortable" type="success" variant="tonal">{{ doneText }}</v-alert>
      </v-card-text>

      <v-card-actions class="px-6 pb-4">
        <v-spacer />
        <v-btn v-if="stage === 'flow' && action === 'security'" :disabled="busy" @click="backToSecurity">Zurück</v-btn>
        <v-btn :disabled="busy" @click="close">{{ stage === 'done' || stage === 'security' ? 'Schließen' : 'Abbrechen' }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
  // The security of the own login inside the app (#97): confirm with the password, then change name/e-mail address, the password,
  // or the second factors. The steps are Authentik's own flows, run by sms-api (see utils/flows.ts).
  import type { AccountFlow, Device, FlowState } from '@/utils/flows'
  import { computed, ref, watch } from 'vue'
  import { useDisplay } from 'vuetify'
  import FlowRunner from '@/components/flow/FlowRunner.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { useConfig } from '@/config'
  import { ApiError } from '@/utils/api'
  import { accountFlows, deviceKind } from '@/utils/flows'

  const props = defineProps<{ action: 'profile' | 'password' | 'security' }>()
  const open = defineModel<boolean>({ required: true })
  const emit = defineEmits<{ changed: [] }>()

  const { mobile } = useDisplay()
  const authBase = new URL(useConfig().oidc.issuer).origin
  const notify = useNotify()
  const state = ref<FlowState | null>(null)
  const stage = ref<'confirm' | 'flow' | 'security' | 'done'>('confirm')
  const devices = ref<Device[]>([])
  const busy = ref(false)
  const loading = ref(false)
  const error = ref('')
  const removing = ref('')
  const running = ref<AccountFlow>('profile')

  const TITLES = { profile: 'Name und E-Mail-Adresse ändern', password: 'Passwort ändern', security: 'Zweiter Faktor' } as const
  const title = computed(() => {
    if (stage.value === 'confirm') {
      return 'Bitte bestätige dich'
    }
    return stage.value === 'flow' && props.action === 'security' ? FLOW_TITLES[running.value] : TITLES[props.action]
  })
  const FLOW_TITLES: Record<AccountFlow, string> = {
    profile: TITLES.profile,
    password: TITLES.password,
    totp: 'Authenticator-App hinzufügen',
    static: 'Wiederherstellungscodes',
  }
  const subtitle = computed(() => stage.value === 'confirm' ? 'Zur Sicherheit fragen wir dein Passwort noch einmal ab, bevor du etwas an deinem Konto änderst.' : '')
  const submitText = computed(() => ({ profile: 'Speichern', password: 'Passwort ändern' } as Record<string, string>)[running.value] ?? 'Weiter')
  const doneText = ref('')

  function deviceSubtitle (d: Device) {
    const used = d.last_used ? `zuletzt benutzt am ${new Date(d.last_used).toLocaleDateString('de-DE')}` : 'noch nicht benutzt'
    return `${deviceKind(d.kind).label}, ${used}`
  }

  function fail (e: unknown) {
    error.value = e instanceof ApiError ? e.message : 'Das hat nicht geklappt. Bitte versuch es noch einmal.'
  }

  async function begin (flow: AccountFlow) {
    error.value = ''
    loading.value = true
    try {
      running.value = flow
      const next = await accountFlows.start(state.value!.id, flow)
      state.value = next
      stage.value = 'flow'
      await finishIfDone(next)
    } catch (error_) {
      fail(error_)
    } finally {
      loading.value = false
    }
  }

  async function loadDevices () {
    devices.value = await accountFlows.devices(state.value!.id)
    stage.value = 'security'
  }

  /** a flow has ended: back to the second factors, or the message that the change is saved */
  async function finishIfDone (next: FlowState) {
    if (next.challenge?.component !== 'done') {
      return
    }
    if (stage.value === 'confirm') {
      await (props.action === 'security' ? loadDevices() : begin(props.action))
      return
    }
    emit('changed')
    if (props.action === 'security') {
      await loadDevices()
      notify.success(running.value === 'static' ? 'Wiederherstellungscodes gespeichert' : 'Zweiter Faktor hinzugefügt')
      return
    }
    doneText.value = props.action === 'profile' ? 'Gespeichert. Name und E-Mail-Adresse sind auf dem neuesten Stand.' : 'Dein Passwort ist geändert. Beim nächsten Anmelden gilt das neue.'
    stage.value = 'done'
  }

  async function answer (body: Record<string, unknown>) {
    error.value = ''
    busy.value = true
    try {
      const next = await accountFlows.step(state.value!.id, body)
      state.value = next
      await finishIfDone(next)
    } catch (error_) {
      fail(error_)
    } finally {
      busy.value = false
    }
  }

  async function remove (d: Device) {
    if (!(await confirm({ title: 'Entfernen?', text: `${d.name || deviceKind(d.kind).label} wird entfernt. Danach brauchst du es beim Anmelden nicht mehr.`, action: 'Entfernen' }))) {
      return
    }
    removing.value = d.pk
    try {
      await accountFlows.removeDevice(state.value!.id, d)
      devices.value = await accountFlows.devices(state.value!.id)
      notify.success('Entfernt')
    } catch (error_) {
      fail(error_)
    } finally {
      removing.value = ''
    }
  }

  async function backToSecurity () {
    error.value = ''
    await loadDevices()
  }

  async function start () {
    stage.value = 'confirm'
    state.value = null
    error.value = ''
    devices.value = []
    loading.value = true
    try {
      state.value = await accountFlows.open()
    } catch (error_) {
      fail(error_)
    } finally {
      loading.value = false
    }
  }

  async function close () {
    open.value = false
    if (state.value) {
      await accountFlows.close(state.value.id)
      state.value = null
    }
  }

  watch(open, value => {
    if (value) {
      start()
    }
  })
</script>
