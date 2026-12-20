<template>
  <div data-test="website-tokens">
    <v-card-text class="text-medium-emphasis">
      Die Website (statisch gebaut, Repo homepage-hugo) holt beim Bauen Gruppen, Organigramm und Termine über die Website-API. Sie bekommt
      nur Namen, und nur von Personen, die in Mein Konto zugestimmt haben: im Moment {{ consents }}.
      Was eine Gruppe dort zeigt, stellst du beim Bearbeiten der Gruppe ein, welche Termine, beim Kalender.
    </v-card-text>

    <v-card-text class="pt-0">
      <div class="text-label-large mb-1">Adresse der API</div>

      <code class="api-url" data-test="website-api-url">{{ apiUrl }}</code>

      <v-btn
        aria-label="Adresse kopieren"
        class="ml-1"
        icon="mdi-content-copy"
        size="small"
        variant="text"
        @click="clipboard.copy(apiUrl)"
      />

      <div class="text-body-small text-medium-emphasis mt-1">
        Mit dem Token im Kopf <code>Authorization: Bearer …</code>; <code>/all</code> liefert alles auf einmal.
      </div>
    </v-card-text>

    <v-list lines="two">
      <v-list-subheader>API-Token</v-list-subheader>

      <v-list-item
        v-for="t in tokens"
        :key="t.id"
        :class="{ 'text-disabled': t.revoked_at }"
        :data-test="`token-${t.name}`"
        :subtitle="describe(t)"
        :title="`${t.name} (…${t.hint})`"
      >
        <template #prepend><v-icon class="mr-2" :color="t.revoked_at ? undefined : 'primary'" icon="mdi-key-outline" /></template>

        <template #append>
          <v-btn
            v-if="!t.revoked_at"
            data-test="token-revoke"
            text="Widerrufen"
            variant="text"
            @click="revoke(t)"
          />
        </template>
      </v-list-item>

      <v-list-item v-if="tokens.length === 0" class="text-medium-emphasis" title="Noch kein Token." />
    </v-list>

    <v-card-actions>
      <FormDialog
        v-model="creating"
        :on-submit="create"
        submit-text="Anlegen"
        subtitle="Der Token wird nur einmal angezeigt. Lege ihn dann in den GitHub Secrets des Website-Repos ab."
        title="Neuer API-Token"
        @open="name = 'Website'"
      >
        <template #activator="{ props: activator }">
          <v-btn v-bind="activator" data-test="token-add" prepend-icon="mdi-plus" variant="text">Token</v-btn>
        </template>

        <v-text-field
          v-model="name"
          data-test="token-name"
          hint="Wofür er ist, z. B. „Website (GitHub)“"
          label="Name"
          persistent-hint
          :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']"
        />
      </FormDialog>
    </v-card-actions>

    <v-dialog v-model="shown" max-width="640" persistent>
      <v-card data-test="token-created" title="Dein neuer Token">
        <v-card-text>
          <p class="mb-3">Kopiere ihn jetzt. Danach ist er nicht mehr zu sehen; wenn er verloren geht, widerrufst du ihn und legst einen neuen an.</p>

          <code class="api-url" data-test="token-value">{{ fresh }}</code>
        </v-card-text>

        <v-card-actions>
          <v-btn prepend-icon="mdi-content-copy" text="Kopieren" variant="text" @click="clipboard.copy(fresh, 'Token kopiert')" />

          <v-spacer />

          <v-btn color="primary" text="Fertig" variant="flat" @click="done" />
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script lang="ts" setup>
  // Verwaltung → Organisation → Website (#275): API tokens for building the website (created once, shown once, revoked), the API's address.
  import { format, parseISO } from 'date-fns'
  import { computed, onMounted, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useClipboard } from '@/composables/clipboard'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'

  interface ApiToken { id: string, name: string, hint: string, created_at: string, last_used_at: string | null, revoked_at: string | null }

  const session = useSessionStore()
  const notify = useNotify()
  const clipboard = useClipboard()
  const tokens = ref<ApiToken[]>([])
  const consentCount = ref(0)
  const creating = ref(false)
  const name = ref('Website')
  const fresh = ref('')
  const shown = ref(false)

  const apiUrl = `${window.location.origin}/api/website/v1`
  const consents = computed(() => (consentCount.value === 1 ? 'eine Person' : `${consentCount.value} Personen`))

  const when = (iso: string) => format(parseISO(iso), 'dd.MM.yyyy HH:mm')
  function describe (t: ApiToken) {
    return [
      `angelegt ${when(t.created_at)}`,
      t.last_used_at ? `zuletzt benutzt ${when(t.last_used_at)}` : 'noch nie benutzt',
      t.revoked_at ? `widerrufen ${when(t.revoked_at)}` : '',
    ].filter(Boolean).join(' · ')
  }

  async function load () {
    const [list, count] = await Promise.all([
      supabase.from('api_tokens').select('id, name, hint, created_at, last_used_at, revoked_at').eq('organization_id', session.org!.id).order('revoked_at', { nullsFirst: true }).order('created_at', { ascending: false }),
      supabase.from('person_website').select('person_id', { count: 'exact', head: true }).eq('organization_id', session.org!.id).eq('consent', true),
    ])
    tokens.value = (list.data ?? []) as ApiToken[]
    consentCount.value = count.count ?? 0
  }

  async function create () {
    const { data, error } = await supabase.rpc('create_api_token', { org: session.org!.id, token_name: name.value.trim() })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    fresh.value = data as string
    shown.value = true
    await load()
    return true
  }

  function done () {
    fresh.value = ''
    shown.value = false
  }

  async function revoke (t: ApiToken) {
    if (!(await confirm({ title: `Token „${t.name}“ widerrufen?`, text: 'Die Website kann damit keine Daten mehr holen, bis sie einen neuen Token bekommt.', action: 'Widerrufen' }))) {
      return
    }
    const { error } = await supabase.rpc('revoke_api_token', { token_id: t.id })
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Token widerrufen')
    await load()
  }

  onMounted(load)
</script>

<style scoped>
.api-url {
  font-size: 0.85rem;
  word-break: break-all;
}
</style>
