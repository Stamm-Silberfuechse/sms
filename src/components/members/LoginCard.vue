<template>
  <v-card variant="flat">
    <v-card-item>
      <v-card-title>Login</v-card-title>
      <v-card-subtitle>Zugang zur App für diese Person</v-card-subtitle>
    </v-card-item>

    <v-card-text v-if="loading">
      <v-skeleton-loader type="list-item-two-line" />
    </v-card-text>

    <template v-else-if="state?.account">
      <v-list-item class="px-4" prepend-icon="mdi-account-check-outline" :subtitle="lastSeen" :title="state.account.email || 'Login verknüpft'" />

      <v-card-actions>
        <v-spacer />
        <v-btn prepend-icon="mdi-link-off" variant="text" @click="unlink">Verknüpfung lösen</v-btn>
      </v-card-actions>
    </template>

    <template v-else-if="state?.invitation">
      <v-card-text>
        <div class="d-flex ga-3 align-start">
          <v-icon color="warning" icon="mdi-email-fast-outline" />

          <div>
            Eingeladen: <strong>{{ state.invitation.email }}</strong><br>
            <span class="text-medium-emphasis text-body-medium">Gültig bis {{ formatDate(state.invitation.expires_at) }}</span>
          </div>
        </div>
      </v-card-text>

      <v-card-actions class="flex-wrap">
        <v-btn prepend-icon="mdi-close" variant="text" @click="unlink">Zurückziehen</v-btn>
        <v-spacer />
        <v-btn prepend-icon="mdi-content-copy" variant="text" @click="copy(state.invitation.link)">Link kopieren</v-btn>
      </v-card-actions>
    </template>

    <v-form v-else ref="form" @submit.prevent="connect">
      <v-card-text>
        <p class="text-medium-emphasis mb-4">
          Hat die Person schon ein Konto, wird es verknüpft. Sonst bekommt sie eine Einladung, mit der sie ihr Passwort festlegt.
        </p>

        <v-text-field
          v-model="email"
          hide-details="auto"
          label="E-Mail-Adresse"
          prepend-inner-icon="mdi-email-outline"
          :rules="[(v: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v?.trim() ?? '') || 'Bitte eine E-Mail-Adresse angeben']"
          type="email"
        />
      </v-card-text>

      <v-card-actions>
        <v-spacer />

        <v-btn
          color="primary"
          :loading="busy"
          prepend-icon="mdi-account-plus-outline"
          type="submit"
          variant="flat"
        >
          Verknüpfen oder einladen
        </v-btn>
      </v-card-actions>
    </v-form>

    <FormDialog v-model="linkDialog" readonly title="Einladung erstellt">
      <p class="mb-4">
        {{ emailed ? 'Die Einladung ist per E-Mail unterwegs.' : 'Schick diesen Link an die Person (z. B. per Messenger):' }}
      </p>

      <v-text-field
        append-inner-icon="mdi-content-copy"
        label="Einladungslink"
        :model-value="createdLink"
        readonly
        @click:append-inner="copy(createdLink)"
      />

      <p class="text-medium-emphasis text-body-small mt-3">Der Link ist 14 Tage gültig und funktioniert einmal.</p>
    </FormDialog>
  </v-card>
</template>

<script lang="ts" setup>
  import { formatDistanceToNow, parseISO } from 'date-fns'
  import { de } from 'date-fns/locale'
  import { computed, onMounted, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useClipboard } from '@/composables/clipboard'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { api, ApiError } from '@/utils/api'
  import { formatDate } from '@/utils/format'

  interface LoginState {
    account: { id: string, email?: string, name?: string, last_seen_at?: string } | null
    invitation: { id: string, email: string, link: string, expires_at: string } | null
  }

  const props = defineProps<{ personId: string, defaultEmail?: string | null }>()
  const emit = defineEmits<{ changed: [] }>()

  const notify = useNotify()
  const { copy } = useClipboard()
  const state = ref<LoginState | null>(null)
  const loading = ref(true)
  const busy = ref(false)
  const email = ref(props.defaultEmail ?? '')
  const form = ref<{ validate: () => Promise<{ valid: boolean }> }>()
  const linkDialog = ref(false)
  const createdLink = ref('')
  const emailed = ref(false)

  const lastSeen = computed(() => state.value?.account?.last_seen_at
    ? `zuletzt aktiv ${formatDistanceToNow(parseISO(state.value.account.last_seen_at), { addSuffix: true, locale: de })}`
    : 'noch nie in der App angemeldet')

  async function load () {
    loading.value = true
    try {
      state.value = await api<LoginState>(`/admin/persons/${props.personId}/login`)
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Login-Status konnte nicht geladen werden.')
    } finally {
      loading.value = false
    }
  }

  async function connect () {
    if (!(await form.value!.validate()).valid) {
      return
    }
    busy.value = true
    try {
      const res = await api<{ status: 'linked' | 'invited', link?: string, emailed?: boolean }>(
        `/admin/persons/${props.personId}/login`, { method: 'POST', body: JSON.stringify({ email: email.value.trim() }) })
      if (res.status === 'linked') {
        notify.success('Vorhandener Login verknüpft')
      } else {
        createdLink.value = res.link!
        emailed.value = !!res.emailed
        linkDialog.value = true
      }
      await load()
      emit('changed')
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
    } finally {
      busy.value = false
    }
  }

  async function unlink () {
    const invited = !state.value?.account
    if (!(await confirm({
      title: invited ? 'Einladung zurückziehen' : 'Verknüpfung lösen',
      text: invited
        ? 'Der Einladungslink funktioniert danach nicht mehr.'
        : 'Der Login bleibt bestehen, sieht aber diese Person (und ggf. ihre Kinder) nicht mehr.',
      action: invited ? 'Zurückziehen' : 'Lösen',
    }))) {
      return
    }
    try {
      await api(`/admin/persons/${props.personId}/login`, { method: 'DELETE' })
      notify.success(invited ? 'Einladung zurückgezogen' : 'Verknüpfung gelöst')
      await load()
      emit('changed')
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
    }
  }

  onMounted(load)
</script>
