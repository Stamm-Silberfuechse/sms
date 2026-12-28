<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'admin' }" title="Datenschutz" />

    <v-row>
      <v-col cols="12" md="6">
        <v-card class="h-100" variant="flat">
          <v-card-item prepend-icon="mdi-lock-outline" title="Verschlüsselung">
            <template #append>
              <v-chip v-if="status" :color="secure ? 'success' : 'error'" size="small" variant="tonal">
                {{ secure ? 'aktiv' : 'unvollständig' }}
              </v-chip>
            </template>
          </v-card-item>

          <v-card-text v-if="status">
            <p class="mb-3">
              Gesundheits- und Bankdaten, Ernährung, Allergien und Antworten von Anmeldungen und die SEPA-Dateien stehen nur verschlüsselt in
              der Datenbank (AES-256-GCM). Der Schlüssel liegt allein beim Server-Dienst sms-api, nicht in der Datenbank; Backups der
              Datenbank enthalten nur verschlüsselte Werte.
            </p>

            <v-table class="facts" density="compact">
              <tbody>
                <tr><th>Mitglieder mit Gesundheits-/Bankdaten</th><td>{{ status.details }}</td></tr>
                <tr><th>Anmeldungen mit Angaben</th><td>{{ status.registrations }}</td></tr>
                <tr><th>SEPA-Dateien</th><td>{{ status.sepa_runs }}</td></tr>
                <tr><th>Unterschriften</th><td>{{ status.signatures }}</td></tr>
                <tr><th>Dokumente</th><td>{{ status.documents }}</td></tr>
                <tr><th>Unverschlüsselt</th><td :class="status.clear ? 'text-error' : ''">{{ status.clear }}</td></tr>
                <tr><th>Schlüssel</th><td>{{ status.key ? `vorhanden (Kennung ${status.key})` : 'fehlt' }}</td></tr>
              </tbody>
            </v-table>

            <p class="text-body-small text-medium-emphasis mt-3 mb-0">
              Ohne den Schlüssel (DATA_KEY in der .env des Servers) sind die Daten verloren, auch in Backups: eine Kopie gehört an einen
              sicheren Ort außerhalb des Servers (Passwortmanager). Die Kennung hilft beim Abgleich, sie verrät nichts über den Schlüssel.
            </p>
          </v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12" md="6">
        <v-card class="h-100" variant="flat">
          <v-card-item prepend-icon="mdi-scale-balance" title="Datenschutzhinweise und Impressum" />

          <v-card-text>
            <v-form ref="legalForm" class="d-flex flex-column ga-2" @submit.prevent="save('legal')">
              <v-text-field
                v-model="settings.policy_url"
                hint="Wird auf der Anmeldeseite, bei Anmeldungen zu Fahrten, öffentlichen Galerien, in „Mein Konto“ und den Einstellungen verlinkt"
                label="Datenschutzhinweise (Adresse)"
                persistent-hint
                placeholder="https://…"
                :rules="[url]"
              />

              <v-text-field v-model="settings.imprint_url" label="Impressum (Adresse)" placeholder="https://…" :rules="[url]" />

              <p class="text-body-small text-medium-emphasis">
                Eigene Seiten aus den Angaben unten: Vorschau dort, veröffentlicht mit der Dokumentation unter <code>/impressum.html</code> und
                <code>/datenschutz.html</code>.
              </p>

              <v-text-field
                v-model="settings.contact"
                hint="Wer Fragen zum Datenschutz beantwortet und Auskunft gibt (in der App unter „Mein Konto“ angezeigt)"
                label="Ansprechperson Datenschutz (Name, E-Mail)"
                persistent-hint
              />

              <div class="d-flex mt-2">
                <v-spacer />
                <v-btn color="primary" :loading="busy === 'legal'" type="submit" variant="flat">Speichern</v-btn>
              </div>
            </v-form>
          </v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12">
        <v-card data-test="legal-details" variant="flat">
          <v-card-item
            prepend-icon="mdi-card-account-details-outline"
            subtitle="Füllen die Vorlagen für Impressum und Datenschutzerklärung; leer bleibt ein gelber Platzhalter"
            title="Angaben für Impressum und Datenschutzerklärung"
          />

          <v-card-text>
            <v-form ref="detailsForm" @submit.prevent="save('details')">
              <div class="form-grid">
                <v-text-field v-model="legal.holder" label="Träger" placeholder="z. B. Pfadfinderstamm Musterfüchse" />
                <v-text-field v-model="legal.federation" label="Zugehörigkeit (optional)" placeholder="z. B. im Bund der Musterpfadfinder" />
                <v-text-field v-model="legal.representative" label="Vertreten durch" />
                <v-text-field v-model="legal.legal_form" label="Rechtsform" placeholder="z. B. nicht eingetragener Verein" />

                <v-textarea
                  v-model="legal.board"
                  auto-grow
                  class="full"
                  hint="Eine Person je Zeile, z. B. „Erika Mustermann (Vorsitzende)“"
                  label="Vorstand"
                  persistent-hint
                  rows="2"
                />

                <v-text-field v-model="legal.street" label="Straße und Hausnummer" />
                <v-text-field v-model="legal.city" label="PLZ Ort" />
                <v-text-field v-model="legal.email" label="E-Mail" :rules="[email]" type="email" />

                <v-text-field
                  v-model="legal.contact_other"
                  hint="Ein zweiter schneller Weg neben der E-Mail"
                  label="Weiterer Kontakt (Telefon oder Kontaktformular)"
                  persistent-hint
                />

                <v-text-field
                  v-model="legal.register"
                  class="full"
                  label="Registerangaben"
                  placeholder="z. B. Der Stamm ist nicht im Vereinsregister eingetragen. Eine Umsatzsteuer-Identifikationsnummer besteht nicht."
                />

                <v-text-field
                  v-model="legal.responsible"
                  hint="Leer: wer den Stamm vertritt"
                  label="Verantwortlich nach § 18 Abs. 2 MStV"
                  persistent-hint
                />

                <div />
                <v-text-field v-model="legal.hosting" label="Server (Anbieter, Anschrift)" placeholder="z. B. Hetzner Online GmbH, Industriestr. 25, 91710 Gunzenhausen" />
                <v-text-field v-model="legal.hosting_location" label="Server (Ort)" placeholder="z. B. Deutschland (Nürnberg)" />
                <v-text-field v-model="legal.mail_provider" label="E-Mail-Versand (Anbieter, Anschrift)" />
                <v-text-field v-model="legal.mail_location" label="E-Mail-Versand (Ort)" />
                <v-text-field v-model="legal.backup_provider" label="Backup-Speicher (Anbieter, Anschrift)" />
                <v-text-field v-model="legal.backup_location" label="Backup-Speicher (Ort)" />
              </div>

              <p class="text-body-small text-medium-emphasis mt-4 mb-0">
                Diese Angaben sind öffentlich: Sie stehen im Impressum und in der Datenschutzerklärung. Die Ansprechperson für den Datenschutz
                ist das Feld oben. Die Texte selbst sind Vorlagen im Repository (<code>docs/impressum.html</code>, <code>docs/datenschutz.html</code>).
              </p>

              <div class="d-flex flex-wrap ga-2 mt-4">
                <v-spacer />
                <v-btn :href="preview('impressum')" prepend-icon="mdi-open-in-new" target="_blank" variant="text">Vorschau Impressum</v-btn>
                <v-btn :href="preview('datenschutz')" prepend-icon="mdi-open-in-new" target="_blank" variant="text">Vorschau Datenschutz</v-btn>
                <v-btn color="primary" :loading="busy === 'details'" type="submit" variant="flat">Speichern</v-btn>
              </div>
            </v-form>
          </v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12">
        <v-card data-test="docs-publish" variant="flat">
          <v-card-item prepend-icon="mdi-book-open-page-variant-outline" title="Dokumentation veröffentlichen">
            <v-card-subtitle class="text-wrap">
              Das Handbuch dieser Version mit Impressum und Datenschutzerklärung aus den Angaben oben<span v-if="docs?.url">, nach
                <a class="text-primary" :href="docs.url" rel="noopener" target="_blank">{{ docs.url }}</a></span>
            </v-card-subtitle>

            <template #append>
              <v-btn
                v-if="docs?.enabled"
                color="primary"
                :loading="busy === 'docs'"
                prepend-icon="mdi-upload-outline"
                variant="flat"
                @click="publishDocs"
              >
                Veröffentlichen
              </v-btn>
            </template>
          </v-card-item>

          <v-card-text>
            <p v-if="docs && !docs.enabled" class="text-medium-emphasis mb-0">{{ docs.reason }}</p>

            <p v-else-if="docs?.current?.published_at" class="text-body-medium text-medium-emphasis mb-0" data-test="docs-current">
              Zuletzt veröffentlicht: {{ formatDateTime(docs.current.published_at!) }}<span v-if="docs.current.version"> · Version {{ docs.current.version }}</span>
            </p>

            <p v-else-if="docs" class="text-medium-emphasis mb-0">Noch nicht aus dem SMS veröffentlicht.</p>
          </v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12">
        <v-card variant="flat">
          <v-card-item prepend-icon="mdi-timer-sand" subtitle="Daten nur so lange wie nötig (Art. 5 DSGVO)" title="Aufbewahrung" />

          <v-card-text>
            <v-form ref="retentionForm" @submit.prevent="save('retention')">
              <div class="form-grid">
                <v-text-field
                  v-model.number="settings.health_months"
                  hint="Gesundheitsdaten und Notfallkontakte ehemaliger Mitglieder, nach dem Austritt"
                  label="Gesundheitsdaten (Monate)"
                  min="0"
                  persistent-hint
                  :rules="[months]"
                  type="number"
                />

                <v-text-field
                  v-model.number="settings.bank_months"
                  hint="Bankdaten ehemaliger Mitglieder, nach Austritt und letzter Lastschrift (SEPA verlangt mindestens 14)"
                  label="Bankdaten (Monate)"
                  min="0"
                  persistent-hint
                  :rules="[months]"
                  type="number"
                />

                <v-text-field
                  v-model.number="settings.former_access_months"
                  hint="So lange nach dem Austritt kann sich ein Login noch einloggen und alles sehen; danach nur noch die eigene Datenauskunft"
                  label="Zugriff Ehemaliger (Monate)"
                  min="0"
                  persistent-hint
                  :rules="[months]"
                  type="number"
                />

                <v-text-field
                  v-model.number="settings.registration_months"
                  hint="Ernährung, Allergien und Antworten von Anmeldungen, nach dem Termin"
                  label="Angaben in Anmeldungen (Monate)"
                  min="0"
                  persistent-hint
                  :rules="[months]"
                  type="number"
                />

                <v-text-field
                  v-model.number="settings.contact_months"
                  hint="Name, E-Mail und Telefon der Anmeldenden und die Namen von Gästen, nach dem Termin"
                  label="Kontaktdaten in Anmeldungen (Monate)"
                  min="0"
                  persistent-hint
                  :rules="[months]"
                  type="number"
                />

                <v-text-field
                  v-model.number="settings.signature_months"
                  hint="Unterschriften unter Anmeldungen, nach dem Termin (Nachweis der Einwilligung; Verjährung 3 Jahre)"
                  label="Unterschriften (Monate)"
                  min="0"
                  persistent-hint
                  :rules="[months]"
                  type="number"
                />

                <v-text-field
                  v-model.number="settings.person_months"
                  hint="Danach wird ein ehemaliges Mitglied ganz gelöscht, mit Familie, Gruppen, Dateien und Verlauf; Beiträge bleiben ohne Namen"
                  label="Ehemalige Mitglieder (Monate)"
                  min="0"
                  persistent-hint
                  :rules="[months]"
                  type="number"
                />

                <v-text-field
                  v-model.number="settings.finance_years"
                  hint="Beitragseinträge und SEPA-Dateien, nach Ende des Jahres (Abgabenordnung: 8 bis 10 Jahre)"
                  label="Finanzdaten (Jahre)"
                  min="0"
                  persistent-hint
                  :rules="[years]"
                  type="number"
                />

                <v-switch
                  v-model="settings.auto"
                  color="primary"
                  hint="Der Server löscht jede Nacht, was fällig ist. Aus: hier unten von Hand löschen."
                  label="Automatisch löschen"
                  persistent-hint
                />
              </div>

              <div class="d-flex mt-4">
                <v-spacer />
                <v-btn color="primary" :loading="busy === 'retention'" type="submit" variant="flat">Speichern</v-btn>
              </div>
            </v-form>
          </v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12">
        <v-card variant="flat">
          <v-card-item prepend-icon="mdi-delete-clock-outline" title="Fällig zum Löschen">
            <template #append>
              <v-btn
                color="error"
                :disabled="dueTotal === 0"
                :loading="busy === 'apply'"
                prepend-icon="mdi-delete-outline"
                variant="tonal"
                @click="apply"
              >
                Jetzt löschen
              </v-btn>
            </template>
          </v-card-item>

          <v-card-text>
            <p v-if="dueTotal === 0" class="text-medium-emphasis mb-0">Nichts fällig.</p>

            <v-expansion-panels v-else variant="accordion">
              <v-expansion-panel v-for="d in due.filter(x => x.count > 0)" :key="d.kind">
                <v-expansion-panel-title>
                  <span><strong>{{ d.count }}</strong> · {{ KINDS[d.kind] ?? d.kind }}</span>
                </v-expansion-panel-title>

                <v-expansion-panel-text>
                  <div v-for="item in d.items" :key="item.id" class="d-flex ga-3 text-body-medium">
                    <span class="flex-grow-1">{{ item.label }}</span>
                    <span class="text-medium-emphasis">{{ item.since ? formatDate(item.since) : '' }}</span>
                  </div>
                </v-expansion-panel-text>
              </v-expansion-panel>
            </v-expansion-panels>

            <p class="text-body-small text-medium-emphasis mt-3 mb-0">
              Die Fristen laufen ab dem Austrittsdatum („Mitglied bis“, Pflicht bei „Ehemalig“), dem Ende des Termins oder dem Ende des
              Jahres. Dokumente haben eine Frist je Tag (Verwaltung → Organisation → Dokument-Tags). Mit den Einträgen gehen auch ihre
              Dateien und Profilbilder (spätestens in der Nacht danach). Ein Login in Authentik bleibt bestehen: löschen kann ihn nur die
              Administration von Authentik.
            </p>
          </v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12">
        <v-card variant="flat">
          <v-card-item prepend-icon="mdi-account-search-outline" title="Auskunft und Nachvollziehbarkeit" />

          <v-card-text>
            <ul class="ml-4">
              <li>Datenauskunft (Art. 15): auf der Seite jedes Mitglieds über <v-icon icon="mdi-file-download-outline" size="small" />, für die eigene Familie unter „Mein Konto“.</li>
              <li>Wer Gesundheits- oder Bankdaten ansieht, ändert oder exportiert, steht im <router-link class="text-primary" :to="{ name: 'admin-log' }">Protokoll</router-link> (Thema „Datenschutz“), ohne die Werte selbst.</li>
              <li>Gesundheitsdaten sehen nur die Familie, die Leitung der eigenen Gruppen und Rollen mit dem Recht dazu; Bankdaten nur die Familie und die Kasse.</li>
              <li>Was der Betrieb sonst braucht (Verzeichnis der Verarbeitungstätigkeiten, Verträge mit Dienstleistern, Datenschutzhinweise): siehe docs/privacy.md im Repository.</li>
            </ul>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>
  </v-container>
</template>

<script lang="ts" setup>
  // Data protection settings of the organization (organizations.settings.privacy): links to the privacy notice and
  // imprint, the contact, retention periods; what is due for deletion (retention_overview / apply_retention) and the
  // encryption status (sms-api /api/privacy/status).
  import { computed, onMounted, reactive, ref } from 'vue'
  import PageTitle from '@/components/PageTitle.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'
  import { formatDate, formatDateTime } from '@/utils/format'

  interface Due { kind: string, count: number, items: Array<{ id: string, label: string, since: string | null }> }
  interface DocsStatus { enabled: boolean, reason: string, url: string, current: { build: string, published_at?: string, version?: string } | null }
  interface Status { key: string | null, details: number, registrations: number, sepa_runs: number, signatures: number, documents: number, clear: number, enforced: boolean }

  const KINDS: Record<string, string> = {
    former_health: 'Gesundheitsdaten und Notfallkontakte ehemaliger Mitglieder',
    former_bank: 'Bankdaten ehemaliger Mitglieder',
    former_clearance: 'Führungszeugnis-Einsichtnahmen ehemaliger Mitglieder (sechs Monate nach Ende der Tätigkeit)',
    registration_health: 'Ernährung, Allergien und Antworten vergangener Anmeldungen',
    former_document: 'Dokumente ehemaliger Mitglieder (Frist je Tag)',
    registration_contact: 'Kontaktdaten der Anmeldenden vergangener Termine',
    registration_guest: 'Namen von Gästen (ohne Mitgliedschaft) vergangener Termine',
    registration_signature: 'Unterschriften unter vergangenen Anmeldungen',
    old_fees: 'Beitragseinträge nach Ablauf der steuerlichen Frist',
    old_sepa: 'SEPA-Dateien nach Ablauf der steuerlichen Frist',
    former_person: 'Ehemalige Mitglieder (ganz)',
  }
  // the details for the imprint and the privacy notice (organizations.settings.legal, #96); sms-api fills the templates with them
  const LEGAL_FIELDS = [
    'holder', 'federation', 'representative', 'board', 'street', 'city', 'legal_form', 'email', 'contact_other', 'register', 'responsible',
    'hosting', 'hosting_location', 'mail_provider', 'mail_location', 'backup_provider', 'backup_location',
  ] as const
  type LegalField = typeof LEGAL_FIELDS[number]
  const emptyLegal = () => Object.fromEntries(LEGAL_FIELDS.map(k => [k, ''])) as Record<LegalField, string>
  const DEFAULTS = {
    policy_url: '', imprint_url: '', contact: '', health_months: 3, bank_months: 14, registration_months: 3, former_access_months: 3,
    contact_months: 12, signature_months: 36, person_months: 36, finance_years: 10, auto: true,
  }

  const session = useSessionStore()
  const notify = useNotify()
  const settings = reactive({ ...DEFAULTS })
  const due = ref<Due[]>([])
  const status = ref<Status | null>(null)
  const docs = ref<DocsStatus | null>(null)
  const legal = reactive<Record<LegalField, string>>(emptyLegal())
  const busy = ref('')
  const detailsForm = ref<{ validate: () => Promise<{ valid: boolean }> }>()
  const legalForm = ref<{ validate: () => Promise<{ valid: boolean }> }>()
  const retentionForm = ref<{ validate: () => Promise<{ valid: boolean }> }>()

  const dueTotal = computed(() => due.value.reduce((s, d) => s + d.count, 0))
  const secure = computed(() => !!status.value?.key && status.value.clear === 0 && status.value.enforced)
  const url = (v: string) => !v || /^https:\/\/\S+$/.test(v.trim()) || 'Eine Adresse mit https://'
  function email (v: string) {
    const [name, domain, ...more] = v.trim().split('@')
    return !v.trim() || (!!name && !!domain && domain.includes('.') && more.length === 0 && !/\s/.test(v.trim())) || 'Eine E-Mail-Adresse'
  }
  const preview = (page: string) => `/api/public/legal/${encodeURIComponent(session.org!.slug)}/${page}.html`
  const months = (v: number) => (Number.isInteger(v) && v >= 0 && v <= 240) || 'Ganze Monate, 0 bis 240'
  const years = (v: number) => (Number.isInteger(v) && v >= 0 && v <= 30) || 'Ganze Jahre, 0 bis 30'

  async function load () {
    const orgId = session.org!.id
    const [org, overview, s, d] = await Promise.all([
      supabase.from('organizations').select('settings').eq('id', orgId).single(),
      supabase.rpc('retention_overview', { org: orgId }),
      api<Status>(`/privacy/status?org=${orgId}`).catch(() => null),
      api<DocsStatus>(`/docs/status?org=${orgId}`).catch(() => null),
    ])
    Object.assign(settings, DEFAULTS, org.data?.settings?.privacy ?? {})
    const saved = org.data?.settings?.legal ?? {}
    Object.assign(legal, Object.fromEntries(LEGAL_FIELDS.map(k => [k, typeof saved[k] === 'string' ? saved[k] : ''])))
    due.value = (overview.data ?? []) as Due[]
    status.value = s
    docs.value = d
    if (overview.error) {
      notify.error(describeError(overview.error))
    }
  }

  async function save (part: 'legal' | 'retention' | 'details') {
    const form = { legal: legalForm, retention: retentionForm, details: detailsForm }[part].value
    if (!(await form!.validate()).valid) {
      return
    }
    busy.value = part
    const orgId = session.org!.id
    const { data: current } = await supabase.from('organizations').select('settings').eq('id', orgId).single()
    const privacy = {
      ...settings, policy_url: settings.policy_url.trim(), imprint_url: settings.imprint_url.trim(), contact: settings.contact.trim(),
    }
    const details = Object.fromEntries(LEGAL_FIELDS.map(k => [k, legal[k].trim()]))
    const next = part === 'details' ? { ...current?.settings, legal: details } : { ...current?.settings, privacy }
    const { error } = await supabase.from('organizations').update({ settings: next }).eq('id', orgId)
    busy.value = ''
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Gespeichert')
    await Promise.all([load(), session.load()])
  }

  async function publishDocs () {
    const ok = await confirm({
      title: 'Dokumentation veröffentlichen',
      text: `Das Handbuch dieser Version mit Impressum und Datenschutzerklärung ersetzt, was unter ${docs.value!.url} steht.`,
      action: 'Veröffentlichen',
    })
    if (!ok) {
      return
    }
    busy.value = 'docs'
    try {
      const result = await api<{ placeholders: number }>('/docs/publish', { method: 'POST', body: JSON.stringify({ org: session.org!.id }) })
      if (result.placeholders > 0) {
        notify.info(`Veröffentlicht; ${result.placeholders} Angaben fehlen noch (gelb markiert)`)
      } else {
        notify.success('Veröffentlicht')
      }
      await Promise.all([load(), session.load()])
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
    } finally {
      busy.value = ''
    }
  }

  async function apply () {
    if (!(await confirm({ title: `${dueTotal.value} Einträge löschen?`, text: 'Die genannten Angaben werden endgültig gelöscht.' }))) {
      return
    }
    busy.value = 'apply'
    const { error } = await supabase.rpc('apply_retention', { org: session.org!.id })
    busy.value = ''
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Gelöscht')
    await load()
  }

  onMounted(load)
</script>

<style scoped>
.facts th {
  font-weight: 400;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  text-align: start;
  width: 60%;
}
</style>
