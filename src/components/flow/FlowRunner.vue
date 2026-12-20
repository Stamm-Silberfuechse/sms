<template>
  <div>
    <v-alert
      v-for="message in generalErrors"
      :key="message"
      class="mb-4"
      density="comfortable"
      type="error"
      variant="tonal"
    >{{ message }}</v-alert>

    <v-alert
      v-if="localError"
      class="mb-4"
      density="comfortable"
      type="error"
      variant="tonal"
    >{{ localError }}</v-alert>

    <!-- e-mail address (login, password reset) -->
    <form v-if="component === 'ak-stage-identification'" @submit.prevent="send({ uid_field: text.uid.trim() })">
      <v-text-field
        v-model="text.uid"
        autocomplete="email"
        autofocus
        class="mb-3"
        :error-messages="errorsFor(challenge, 'uid_field')"
        label="E-Mail-Adresse"
        type="email"
      />

      <v-btn
        block
        color="primary"
        :disabled="!text.uid.trim()"
        :loading="busy"
        type="submit"
      >Weiter</v-btn>
    </form>

    <!-- password (login) -->
    <form v-else-if="component === 'ak-stage-password'" @submit.prevent="send({ password: text.password })">
      <v-text-field
        v-model="text.password"
        :append-inner-icon="showable ? (reveal ? 'mdi-eye-off-outline' : 'mdi-eye-outline') : undefined"
        autocomplete="current-password"
        autofocus
        class="mb-3"
        :error-messages="errorsFor(challenge, 'password')"
        label="Passwort"
        :type="showable && reveal ? 'text' : 'password'"
        @click:append-inner="reveal = !reveal"
      />

      <v-btn
        block
        color="primary"
        :disabled="!text.password"
        :loading="busy"
        type="submit"
      >Bestätigen</v-btn>
    </form>

    <!-- forms: name, e-mail address, new password, registration ... -->
    <form v-else-if="component === 'ak-stage-prompt'" @submit.prevent="send(promptAnswer(challenge, values))">
      <template v-for="f in fields" :key="f.field_key">
        <v-alert
          v-if="f.type === 'alert_info' || f.type === 'alert_warning'"
          class="mb-4"
          density="comfortable"
          :type="f.type === 'alert_warning' ? 'warning' : 'info'"
          variant="tonal"
        >{{ f.initial_value || f.placeholder }}</v-alert>

        <p v-else-if="f.type === 'static'" class="mb-4">{{ f.initial_value }}</p>
        <v-divider v-else-if="f.type === 'separator'" class="mb-4" />

        <v-checkbox
          v-else-if="f.type === 'checkbox'"
          v-model="values[f.field_key] as boolean"
          class="mb-3"
          :error-messages="errorsFor(challenge, f.field_key)"
          :hint="f.sub_text"
          :label="fieldLabel(f)"
        />

        <v-select
          v-else-if="f.type === 'dropdown'"
          v-model="values[f.field_key] as string"
          class="mb-3"
          :error-messages="errorsFor(challenge, f.field_key)"
          :items="f.choices ?? []"
          :label="fieldLabel(f)"
        />

        <v-text-field
          v-else-if="isShown(f)"
          v-model="values[f.field_key] as string"
          :autocomplete="autocompleteOf(f)"
          class="mb-3"
          :error-messages="errorsFor(challenge, f.field_key)"
          :hint="f.sub_text"
          :label="fieldLabel(f)"
          :persistent-hint="Boolean(f.sub_text)"
          :readonly="f.type.endsWith('read_only')"
          :required="f.required"
          :type="inputType(f)"
        />
      </template>

      <v-btn block color="primary" :loading="busy" type="submit">{{ submitLabel }}</v-btn>
    </form>

    <!-- second factor when signing in -->
    <div v-else-if="component === 'ak-stage-authenticator-validate'">
      <template v-if="checks.length === 0">
        <v-alert density="comfortable" type="warning" variant="tonal">
          Hier kannst du nur einen Code verwenden (Authenticator-App oder Wiederherstellungscode). Ein Sicherheitsschlüssel funktioniert nur bei Authentik selbst.
        </v-alert>
      </template>

      <template v-else>
        <v-chip-group
          v-if="checks.length > 1"
          v-model="chosen"
          class="mb-2"
          column
          mandatory
        >
          <v-chip
            v-for="c in checks"
            :key="c.device_class"
            :prepend-icon="CHECK_CLASSES[c.device_class]!.icon"
            :value="c.device_class"
          >{{ CHECK_CLASSES[c.device_class]!.label }}</v-chip>
        </v-chip-group>

        <form @submit.prevent="send({ code: text.code.trim() })">
          <v-text-field
            v-model="text.code"
            autocomplete="one-time-code"
            autofocus
            class="mb-3"
            :error-messages="errorsFor(challenge, 'code')"
            :label="chosen === 'static' ? 'Wiederherstellungscode' : 'Code aus der Authenticator-App'"
          />

          <v-btn
            block
            color="primary"
            :disabled="!text.code.trim()"
            :loading="busy"
            type="submit"
          >Bestätigen</v-btn>
        </form>

      </template>
    </div>

    <!-- set up an authenticator app -->
    <form v-else-if="component === 'ak-stage-authenticator-totp'" @submit.prevent="send({ code: text.code.trim() })">
      <p class="mb-2">Scanne den Code mit einer Authenticator-App (z. B. Aegis, FreeOTP, Google Authenticator) und gib den angezeigten sechsstelligen Code ein.</p>

      <div class="d-flex justify-center mb-2">
        <img
          v-if="qr"
          alt="QR-Code zum Einrichten"
          class="rounded"
          height="200"
          :src="qr"
          width="200"
        >
      </div>

      <p class="text-medium-emphasis text-body-small mb-4">
        Oder von Hand eingeben:
        <code class="user-select-all">{{ secret }}</code>
      </p>

      <v-text-field
        v-model="text.code"
        autocomplete="one-time-code"
        autofocus
        class="mb-3"
        :error-messages="errorsFor(challenge, 'code')"
        inputmode="numeric"
        label="Code"
      />

      <v-btn
        block
        color="primary"
        :disabled="!text.code.trim()"
        :loading="busy"
        type="submit"
      >Authenticator-App hinzufügen</v-btn>
    </form>

    <!-- recovery codes -->
    <div v-else-if="component === 'ak-stage-authenticator-static'">
      <p class="mb-2">Bewahre diese Codes sicher auf, zum Beispiel in einem Passwortmanager. Jeder Code gilt einmal, falls du deinen zweiten Faktor nicht zur Hand hast.</p>

      <v-sheet class="pa-3 mb-4 font-mono" color="surface-variant" rounded>
        <div v-for="code in codes" :key="code" class="user-select-all">{{ code }}</div>
      </v-sheet>

      <div class="d-flex ga-2">
        <v-btn prepend-icon="mdi-content-copy" variant="tonal" @click="copyCodes">Kopieren</v-btn>
        <v-btn class="flex-grow-1" color="primary" :loading="busy" @click="send({})">Ich habe sie gespeichert</v-btn>
      </div>
    </div>

    <!-- e-mail on its way (registration, password reset) -->
    <div v-else-if="component === 'ak-stage-email'">
      <v-alert density="comfortable" type="success" variant="tonal">
        Wir haben dir eine E-Mail geschickt. Öffne den Link darin, um weiterzumachen (auch im Spam-Ordner nachsehen). Der Link ist nur kurz gültig.
      </v-alert>
    </div>

    <!-- consent -->
    <div v-else-if="component === 'ak-stage-consent'">
      <p class="mb-2">{{ challenge.header_text ?? 'Bitte bestätige.' }}</p>

      <ul class="mb-4 ml-4">
        <li v-for="p in permissions" :key="p.name">{{ p.name }}</li>
      </ul>

      <v-btn block color="primary" :loading="busy" @click="send({ token: challenge.token })">Weiter</v-btn>
    </div>

    <!-- access denied -->
    <v-alert v-else-if="component === 'ak-stage-access-denied'" density="comfortable" type="error" variant="tonal">
      {{ challenge.error_message || 'Das ist nicht möglich.' }}
    </v-alert>

    <v-alert v-else density="comfortable" type="warning" variant="tonal">
      Dieser Schritt ({{ component }}) kann hier nicht angezeigt werden. Bitte nutze die Anmeldeseite.
    </v-alert>
  </div>
</template>

<script lang="ts" setup>
  // One step of an Authentik flow (login, change data, second factors, registration ...), drawn in the app's design.
  // The parent owns the flow (see utils/flows.ts) and answers through `answer`.
  import type { Challenge, PromptField } from '@/utils/flows'
  import QRCode from 'qrcode'
  import { computed, reactive, ref, watch } from 'vue'
  import { useClipboard } from '@/composables/clipboard'
  import { CHECK_CLASSES, deviceChallenges, errorsFor, fieldLabel, initialValues, isShown, otherErrors, otpSecret, promptAnswer, promptFields } from '@/utils/flows'

  const props = defineProps<{ challenge: Challenge, busy?: boolean, submitText?: string }>()
  const emit = defineEmits<{ answer: [Record<string, unknown>] }>()

  const clipboard = useClipboard()
  const component = computed(() => props.challenge.component)
  const text = reactive({ uid: '', password: '', code: '' })
  const values = reactive<Record<string, unknown>>({})
  // Authentik's option of the password stage ("Passwort anzeigen", allow_show_password): the field gets an eye button
  const reveal = ref(false)
  const showable = computed(() => props.challenge?.allow_show_password === true)
  const chosen = ref('')
  const qr = ref('')
  const localError = ref('')

  const fields = computed(() => promptFields(props.challenge))
  const checks = computed(() => deviceChallenges(props.challenge))
  const codes = computed(() => (props.challenge.codes as string[] | undefined) ?? [])
  const secret = computed(() => otpSecret(String(props.challenge.config_url ?? '')))
  const permissions = computed(() => (props.challenge.permissions as Array<{ name: string }> | undefined) ?? [])
  const submitLabel = computed(() => props.submitText ?? 'Weiter')

  // messages for fields that are not on screen (and the whole step)
  const generalErrors = computed(() => otherErrors(props.challenge, [
    'uid_field', 'password', 'code', ...fields.value.map(f => f.field_key),
  ]))

  const INPUT_TYPES: Record<string, string> = { 'password': 'password', 'email': 'email', 'number': 'number', 'date': 'date', 'date-time': 'datetime-local' }
  const inputType = (f: PromptField) => INPUT_TYPES[f.type] ?? 'text'
  function autocompleteOf (f: PromptField) {
    if (f.type === 'password') {
      return 'new-password'
    }
    if (f.type === 'email') {
      return 'email'
    }
    return f.field_key === 'name' ? 'name' : 'off'
  }

  // a new step starts with clean inputs (the answers of the last one are gone), and the values the step brings
  watch(() => props.challenge, async (challenge, before) => {
    localError.value = ''
    text.code = ''
    text.password = ''
    // the same form again with messages: what was typed stays (except passwords)
    const again = challenge.component === 'ak-stage-prompt' && before?.component === 'ak-stage-prompt' && Boolean(challenge.response_errors)
    const typed = again ? { ...values } : {}
    for (const key of Object.keys(values)) {
      delete values[key]
    }
    if (challenge.component === 'ak-stage-prompt') {
      const fields = promptFields(challenge)
      Object.assign(values, initialValues(fields))
      for (const f of fields.filter(f => f.type !== 'password' && f.field_key in typed)) {
        values[f.field_key] = typed[f.field_key]
      }
    }
    if (challenge.component === 'ak-stage-authenticator-validate') {
      chosen.value = deviceChallenges(challenge)[0]?.device_class ?? ''
    }
    qr.value = challenge.component === 'ak-stage-authenticator-totp' && challenge.config_url
      ? await QRCode.toDataURL(String(challenge.config_url), { margin: 1, width: 400 })
      : ''
  }, { immediate: true })

  function send (answer: Record<string, unknown>) {
    emit('answer', { component: props.challenge.component, ...answer })
  }

  async function copyCodes () {
    await clipboard.copy(codes.value.join('\n'), 'Codes kopiert')
  }
</script>
