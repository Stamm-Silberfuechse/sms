<template>
  <div class="pa-4 pa-sm-6">
    <v-progress-linear v-if="loading" indeterminate />

    <v-alert
      v-else-if="denied"
      data-test="storage-denied"
      density="compact"
      type="info"
      variant="tonal"
    >
      Wo die Dateien liegen, gilt für die ganze Installation. Das ändert nur die Plattform-Administration (Superuser in Authentik).
    </v-alert>

    <v-alert
      v-else-if="state?.mode === 'legacy'"
      density="compact"
      type="info"
      variant="tonal"
    >
      Die Dateien liegen noch direkt im Speicher-Dienst dieses Servers. Um hier wählen zu können, muss einmalig das Speicher-Gateway
      eingerichtet werden (<code>deploy/storage-gateway.sh migrate</code>); danach läuft alles wie bisher.
    </v-alert>

    <template v-else-if="state">
      <v-alert
        v-if="state.gateway === 'down'"
        class="mb-4"
        density="compact"
        type="error"
        variant="tonal"
      >Der Speicher-Dienst (Gateway) antwortet nicht. Dateien sind gerade nicht erreichbar.</v-alert>

      <v-alert
        v-else-if="!state.serving"
        class="mb-4"
        density="compact"
        type="warning"
        variant="tonal"
      >Das Gateway liefert noch nichts aus; das dauert nach einem Neustart einen Moment.</v-alert>

      <v-alert
        v-if="!state.secrets_readable"
        class="mb-4"
        density="compact"
        type="error"
        variant="tonal"
      >Die gespeicherten Zugangsdaten lassen sich nicht lesen (SETTINGS_KEY geändert?). Bitte den Speicher neu einrichten.</v-alert>

      <v-card border variant="flat">
        <v-card-item :prepend-icon="ICONS[state.current!.kind]" :subtitle="describe(state.current!)" :title="state.current!.name">
          <template #append>
            <v-btn
              class="mr-2"
              :loading="testing"
              prepend-icon="mdi-lan-check"
              variant="text"
              @click="testCurrent"
            >Verbindung testen</v-btn>

            <v-btn
              color="primary"
              :disabled="busy || !!state.job && state.job.state !== 'done'"
              prepend-icon="mdi-swap-horizontal"
              variant="tonal"
              @click="openWizard"
            >Speicher wechseln</v-btn>
          </template>
        </v-card-item>

        <v-card-text>
          <p class="text-body-medium">
            Alle Dateien (Fotos, Profilbilder, Anhänge) liegen hier. Verbrauch und Ordner siehst du unter
            <router-link :to="{ name: 'admin-files' }">Verwaltung → Dateien</router-link>.
          </p>

          <v-alert
            v-if="testResult"
            class="mt-3"
            density="compact"
            :type="testResult.ok ? 'success' : 'error'"
            variant="tonal"
          >{{ testResult.ok ? 'Verbindung in Ordnung: Der Speicher ist erreichbar und beschreibbar.' : testResult.error }}</v-alert>
        </v-card-text>
      </v-card>

      <!-- a move that is running or waiting to be switched -->
      <v-card
        v-if="state.job && state.job.state !== 'done'"
        class="mt-4"
        data-test="storage-move"
        variant="tonal"
      >
        <v-card-item prepend-icon="mdi-truck-delivery-outline" :title="`Umzug zu: ${state.next?.name ?? ''}`" />

        <v-card-text>
          <template v-if="state.job.state === 'copying'">
            <p class="mb-2">Die Dateien werden kopiert. Das Teilen und Hochladen geht währenddessen normal weiter.</p>

            <v-progress-linear
              color="primary"
              height="8"
              :indeterminate="!state.job.total_bytes"
              :model-value="state.job.total_bytes ? (state.job.bytes / state.job.total_bytes) * 100 : 0"
              rounded
            />

            <p v-if="state.job.total_bytes" class="mt-2 text-body-small text-medium-emphasis">
              {{ formatSize(state.job.bytes) }} von {{ formatSize(state.job.total_bytes) }}
            </p>
          </template>

          <template v-else-if="state.job.state === 'copied'">
            <p>Alle Dateien sind im neuen Speicher. Beim Umschalten wird noch einmal nachkopiert und geprüft, ob nichts fehlt; erst dann wird umgestellt. Der alte Speicher bleibt unangetastet.</p>
          </template>

          <v-alert
            v-else
            density="compact"
            type="error"
            variant="tonal"
          >{{ state.job.error || 'Der Umzug ist fehlgeschlagen.' }}</v-alert>
        </v-card-text>

        <v-card-actions>
          <v-btn
            v-if="state.job.state === 'copied'"
            color="primary"
            :loading="switching"
            prepend-icon="mdi-check-circle-outline"
            variant="flat"
            @click="switchOver"
          >Prüfen und umschalten</v-btn>

          <v-btn :disabled="switching" variant="text" @click="cancel">{{ state.job.state === 'failed' ? 'Verwerfen' : 'Abbrechen' }}</v-btn>
        </v-card-actions>
      </v-card>

      <p v-else-if="state.job?.state === 'done'" class="mt-4 text-body-small text-medium-emphasis">
        Zuletzt umgezogen am {{ formatDateTime(state.job.finished_at!) }}. Der vorherige Speicher wurde nicht gelöscht; wenn alles passt, kannst du ihn selbst aufräumen.
      </p>
    </template>

    <v-dialog v-model="wizard" max-width="640" persistent>
      <v-card title="Speicher wechseln">
        <v-card-text>
          <v-radio-group v-model="draft.kind" class="mb-2" hide-details>
            <v-radio
              v-for="(label, kind) in LABELS"
              :key="kind"
              :disabled="kind === state?.current?.kind && kind === 'local'"
              :label="label"
              :value="kind"
            />
          </v-radio-group>

          <div class="form-grid mt-4">
            <template v-if="draft.kind === 's3'">
              <v-text-field
                v-model="draft.config.endpoint"
                class="full"
                hint="Leer lassen für Amazon S3. Sonst z. B. https://s3.example.org (Hetzner, IONOS, MinIO …)"
                label="Adresse des S3-Servers"
                persistent-hint
              />

              <v-text-field v-model="draft.config.bucket" label="Bucket (optional mit Ordner)" placeholder="mein-bucket/sms" />
              <v-text-field v-model="draft.config.region" label="Region" placeholder="eu-central-1" />
              <v-text-field v-model="draft.secrets.access_key_id" autocomplete="off" label="Zugangsschlüssel (Access Key)" />

              <v-text-field
                v-model="draft.secrets.secret_access_key"
                autocomplete="off"
                label="Geheimer Schlüssel (Secret Key)"
                type="password"
              />
            </template>

            <template v-else-if="draft.kind === 'nextcloud'">
              <v-text-field
                v-model="draft.config.url"
                class="full"
                hint="In Nextcloud unten links unter „Einstellungen“ → „WebDAV“, endet auf /remote.php/dav/files/BENUTZER/"
                label="WebDAV-Adresse"
                persistent-hint
              />

              <v-select
                v-model="draft.config.vendor"
                hint="Nextcloud prüft Dateien beim Hochladen mit Prüfsummen; andere WebDAV-Server (ownCloud, Synology, …) brauchen „Anderer Server“."
                item-title="title"
                item-value="value"
                :items="[{ value: 'nextcloud', title: 'Nextcloud' }, { value: 'other', title: 'Anderer WebDAV-Server' }]"
                label="Art des Servers"
                persistent-hint
              />

              <v-text-field v-model="draft.config.user" autocomplete="off" label="Anmeldename" />

              <v-text-field
                v-model="draft.secrets.password"
                autocomplete="new-password"
                hint="Am besten ein App-Passwort (Nextcloud → Sicherheit)"
                label="Passwort"
                persistent-hint
                type="password"
              />

              <v-text-field v-model="draft.config.path" class="full" label="Ordner in Nextcloud (optional)" placeholder="SMS-Dateien" />
            </template>

            <template v-else-if="draft.kind === 'gdrive'">
              <v-text-field
                v-model="draft.config.shared_drive_id"
                class="full"
                hint="Letzter Teil der Adresse des geteilten Laufwerks in Google Drive (drive.google.com/drive/folders/ID)"
                label="ID des geteilten Laufwerks"
                persistent-hint
              />

              <v-text-field v-model="draft.config.path" class="full" label="Ordner im Laufwerk (optional)" placeholder="SMS" />

              <v-textarea
                v-model="draft.secrets.service_account"
                auto-grow
                class="full"
                hint="Inhalt der JSON-Datei des Dienstkontos (Google Cloud → IAM → Dienstkonten → Schlüssel). Das Dienstkonto muss Mitglied des Laufwerks sein (Rolle „Bearbeiter“ oder „Inhaltsmanager“)."
                label="Schlüssel des Dienstkontos (JSON)"
                persistent-hint
                rows="3"
              />
            </template>

            <p v-else class="full text-body-medium">Die Dateien kommen zurück auf diesen Server.</p>
          </div>

          <v-alert
            v-if="wizardTest"
            class="mt-4"
            data-test="wizard-test"
            density="compact"
            :type="wizardTest.ok ? 'success' : 'error'"
            variant="tonal"
          >{{ wizardTest.ok ? 'Verbindung in Ordnung.' : wizardTest.error }}</v-alert>

          <v-alert
            v-if="draft.kind !== 'local' && !wizardTest?.ok"
            class="mt-4"
            density="compact"
            type="info"
            variant="tonal"
          >Zugangsdaten werden verschlüsselt gespeichert. Erst testen, dann den Umzug starten.</v-alert>
        </v-card-text>

        <v-card-actions>
          <v-btn :disabled="busy" @click="wizard = false">Abbrechen</v-btn>
          <v-spacer />

          <v-btn
            :loading="wizardTesting"
            prepend-icon="mdi-lan-check"
            variant="text"
            @click="testDraft"
          >Verbindung testen</v-btn>

          <v-btn
            color="primary"
            :disabled="!wizardTest?.ok"
            :loading="busy"
            variant="flat"
            @click="startMove"
          >Umzug starten</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script lang="ts" setup>
  // Where the files live (Verwaltung → Organisation → Speicher): this server, S3, Nextcloud (WebDAV) or Google Drive. Changing it is a guided
  // move: test the connection, copy everything (progress), check and switch. The old storage stays untouched. Secrets go to sms-api only
  // and are never shown again.
  import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
  import { useNotify } from '@/composables/notify'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'
  import { formatDateTime } from '@/utils/format'
  import { formatSize } from '@/utils/storage'

  type Kind = 'local' | 's3' | 'nextcloud' | 'gdrive'
  interface Target { kind: Kind, name: string, config: Record<string, string>, has_secret: boolean }
  interface Job { state: 'copying' | 'copied' | 'failed' | 'done', started_at: string, finished_at: string | null, error: string | null, bytes: number, total_bytes: number }
  interface State { mode: 'legacy' | 'gateway', gateway: 'up' | 'down', serving: boolean, secrets_readable: boolean, current: Target | null, next: Target | null, job: Job | null }

  const LABELS: Record<Kind, string> = { local: 'Dieser Server', s3: 'S3-Speicher', nextcloud: 'Nextcloud (WebDAV)', gdrive: 'Google Drive' }
  const ICONS: Record<Kind, string> = { local: 'mdi-server-outline', s3: 'mdi-aws', nextcloud: 'mdi-cloud-outline', gdrive: 'mdi-google-drive' }

  const session = useSessionStore()
  const notify = useNotify()
  const state = ref<State | null>(null)
  const loading = ref(true)
  const denied = ref(false)
  const busy = ref(false)
  const switching = ref(false)
  const testing = ref(false)
  const testResult = ref<{ ok: boolean, error?: string } | null>(null)
  const wizard = ref(false)
  const wizardTest = ref<{ ok: boolean, error?: string } | null>(null)
  const wizardTesting = ref(false)
  const draft = reactive({ kind: 's3' as Kind, config: { vendor: 'nextcloud' } as Record<string, string>, secrets: {} as Record<string, string> })
  let timer: ReturnType<typeof setInterval> | undefined

  const org = () => session.org!.id
  const fail = (error: unknown) => notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')

  function describe (t: Target) {
    switch (t.kind) {
      case 's3': { return `${t.config.endpoint || 'Amazon S3'} · ${t.config.bucket}` }
      case 'nextcloud': { return `${t.config.url}${t.config.path ? ` · ${t.config.path}` : ''}` }
      case 'gdrive': { return `Geteiltes Laufwerk ${t.config.shared_drive_id}${t.config.path ? ` · ${t.config.path}` : ''}` }
      default: { return 'Der Speicherplatz des Servers, auf dem die App läuft' }
    }
  }

  async function load () {
    try {
      state.value = await api<State>(`/admin/storage/target?org=${org()}`)
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) {
        denied.value = true
      } else {
        fail(error)
      }
    } finally {
      loading.value = false
    }
    // while copying the progress follows along
    clearInterval(timer)
    if (state.value?.job?.state === 'copying') {
      timer = setInterval(load, 2000)
    }
  }

  async function testCurrent () {
    testing.value = true
    testResult.value = null
    try {
      testResult.value = await api(`/admin/storage/target/test`, { method: 'POST', body: JSON.stringify({ org: org(), use_saved: true }) })
    } catch (error) {
      fail(error)
    } finally {
      testing.value = false
    }
  }

  function openWizard () {
    Object.assign(draft, { kind: state.value?.current?.kind === 'local' ? 's3' : 'local', config: { vendor: 'nextcloud' }, secrets: {} })
    wizardTest.value = null
    wizard.value = true
  }

  const payload = () => ({ kind: draft.kind, config: draft.config, secrets: draft.secrets })

  async function testDraft () {
    wizardTesting.value = true
    wizardTest.value = null
    try {
      wizardTest.value = await api('/admin/storage/target/test', { method: 'POST', body: JSON.stringify({ org: org(), target: payload() }) })
    } catch (error) {
      wizardTest.value = { ok: false, error: error instanceof ApiError ? error.message : 'Das hat nicht geklappt.' }
    } finally {
      wizardTesting.value = false
    }
  }

  async function startMove () {
    busy.value = true
    try {
      state.value = await api<State>('/admin/storage/target/move', { method: 'POST', body: JSON.stringify({ org: org(), target: payload() }) })
      wizard.value = false
      notify.success('Umzug gestartet')
      await load()
    } catch (error) {
      fail(error)
    } finally {
      busy.value = false
    }
  }

  async function switchOver () {
    switching.value = true
    try {
      await api('/admin/storage/target/switch', { method: 'POST', body: JSON.stringify({ org: org() }) })
      notify.success('Die Dateien liegen jetzt im neuen Speicher.')
      await load()
    } catch (error) {
      fail(error)
    } finally {
      switching.value = false
    }
  }

  async function cancel () {
    try {
      await api('/admin/storage/target/cancel', { method: 'POST', body: JSON.stringify({ org: org() }) })
      await load()
    } catch (error) {
      fail(error)
    }
  }

  onMounted(load)
  onBeforeUnmount(() => clearInterval(timer))
</script>
