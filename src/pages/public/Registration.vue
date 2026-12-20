<template>
  <v-app>
    <v-app-bar color="primary" density="comfortable" flat>
      <v-app-bar-title class="font-Quicksand font-weight-bold">{{ data?.organization.name ?? config.title }}</v-app-bar-title>

      <PublicAccountMenu />
    </v-app-bar>

    <v-main>
      <v-container max-width="1400">
        <div class="form-column">
          <div v-if="loading" class="d-flex justify-center pt-16">
            <v-progress-linear
              color="primary"
              height="6"
              indeterminate
              rounded
              style="max-width: 200px;"
            />
          </div>

          <v-card v-else-if="!data" class="mt-12 pa-8 text-center" variant="flat">
            <v-icon class="mb-2" color="medium-emphasis" icon="mdi-calendar-remove-outline" size="48" />
            <p class="text-medium-emphasis">{{ loadError }}</p>
          </v-card>

          <template v-else>
            <v-img
              v-if="data.cover"
              class="mt-4 rounded-lg"
              cover
              :position="`50% ${data.cover.focus_y * 100}%`"
              :src="data.cover.url"
              style="height: clamp(140px, 24vw, 320px);"
            />

            <div class="mt-4 mb-6">
              <div class="text-label-large text-medium-emphasis text-uppercase">Anmeldung</div>
              <h1 class="heading text-primary font-Quicksand font-weight-bold">{{ data.event.title }}</h1>

              <div class="d-flex flex-column ga-2 mt-3 text-body-large">
                <div class="d-flex ga-3"><v-icon color="primary" icon="mdi-calendar-outline" />{{ formatRange(data.event) }}</div>
                <div v-if="data.event.location" class="d-flex ga-3"><v-icon color="primary" icon="mdi-map-marker-outline" />{{ data.event.location }}</div>
              </div>

              <PlaceMap v-if="data.event.point" class="mt-3" :height="180" :markers="[{ ...data.event.point, label: data.event.location }]" />
              <p v-if="data.event.description" class="mt-4" style="white-space: pre-line;">{{ plainText(data.event.description) }}</p>

              <div class="d-flex flex-wrap ga-2 mt-4">
                <v-chip v-if="data.event.fee !== null" color="primary" prepend-icon="mdi-cash" variant="tonal">
                  {{ data.event.fee === 0 ? 'Kostenlos' : `${formatEuro(data.event.fee)} pro Person` }}
                </v-chip>

                <v-chip v-if="data.event.deadline" prepend-icon="mdi-timer-sand" variant="tonal">
                  Anmeldeschluss {{ formatDateTime(data.event.deadline) }}
                </v-chip>
              </div>

              <v-alert
                v-if="data.event.info"
                class="mt-4"
                icon="mdi-information-outline"
                style="white-space: pre-line;"
                variant="tonal"
              >
                {{ data.event.info }}
              </v-alert>
            </div>

            <v-alert v-if="data.event.closed" icon="mdi-lock-outline" type="warning" variant="tonal">{{ data.event.closed }}</v-alert>

            <!-- done -->
            <v-card v-else-if="result" class="pa-2" variant="flat">
              <v-card-item>
                <template #prepend><v-icon color="success" icon="mdi-check-circle" size="40" /></template>
                <v-card-title class="text-wrap">Danke, die Anmeldung ist da!</v-card-title>
              </v-card-item>

              <v-list>
                <v-list-item
                  v-for="p in result.participants"
                  :key="p.first_name + p.last_name"
                  prepend-icon="mdi-account-check-outline"
                  subtitle="angemeldet"
                  :title="`${p.first_name} ${p.last_name}`"
                />
              </v-list>

              <v-card-text>
                <p v-if="result.total">Zusammen {{ formatEuro(result.total) }}.</p>

                <p class="text-medium-emphasis mt-2">
                  {{ result.mail_sent ? `Eine Bestätigung ging an ${contact.email}.` : 'Eine Bestätigung per Mail gibt es gerade nicht; die Anmeldung ist trotzdem gespeichert.' }}
                </p>
              </v-card-text>

              <v-card-actions>
                <v-btn prepend-icon="mdi-account-plus-outline" variant="text" @click="restart">Weitere Anmeldung</v-btn>
              </v-card-actions>
            </v-card>

            <v-form v-else ref="form" @submit.prevent="submit">
              <!-- signed in: pick members of the own family -->
              <v-card v-if="family.length > 0" class="mb-4" variant="flat">
                <v-card-item
                  subtitle="Name, Geburtsdatum und Gesundheitsangaben werden übernommen."
                  :title="session.mode === 'self' ? 'Dich anmelden' : 'Aus deiner Familie'"
                />

                <v-card-text class="d-flex flex-wrap ga-2">
                  <v-chip
                    v-for="p in family"
                    :key="p.id"
                    :color="isPicked(p.id) ? 'primary' : undefined"
                    :disabled="registeredIds.has(p.id)"
                    :prepend-icon="registeredIds.has(p.id) ? 'mdi-check' : (isPicked(p.id) ? 'mdi-checkbox-marked-circle' : 'mdi-plus')"
                    :variant="isPicked(p.id) ? 'flat' : 'outlined'"
                    @click="toggleMember(p)"
                  >
                    {{ session.mode === 'self' ? 'Mich anmelden' : p.first_name }}{{ registeredIds.has(p.id) ? ' (angemeldet)' : '' }}
                  </v-chip>
                </v-card-text>
              </v-card>

              <v-card v-for="(p, i) in participants" :key="p.uid" class="mb-4" variant="flat">
                <v-card-item>
                  <v-card-title>{{ p.first_name ? `${p.first_name} ${p.last_name}` : `Person ${i + 1}` }}</v-card-title>
                  <v-card-subtitle v-if="p.person_id">Mitglied – Angaben aus der Mitgliederverwaltung</v-card-subtitle>

                  <template v-if="participants.length > 1" #append>
                    <v-btn
                      aria-label="Person entfernen"
                      icon="mdi-close"
                      size="small"
                      variant="text"
                      @click="participants.splice(i, 1)"
                    />
                  </template>
                </v-card-item>

                <v-card-text>
                  <div class="form-grid">
                    <v-text-field v-model="p.first_name" label="Vorname" :readonly="!!p.person_id" :rules="[required]" />
                    <v-text-field v-model="p.last_name" label="Nachname" :readonly="!!p.person_id" :rules="[required]" />
                    <FieldInput v-model="p.birthday" :field="{ key: 'birthday', label: 'Geburtsdatum', type: 'date', options: [], required: true }" />
                    <FieldInput v-if="dietField" v-model="p.diet" :field="dietField" />
                    <FieldInput v-if="data.allergies" v-model="p.allergies" class="full" :field="{ key: 'allergies', label: data.allergies.label, type: 'textarea', options: [], required: false }" />

                    <FieldInput
                      v-for="f in data.fields"
                      :key="f.key"
                      v-model="p.answers[f.key]"
                      :class="{ full: f.type === 'textarea' || f.type === 'boolean' }"
                      :field="f"
                    />
                  </div>
                </v-card-text>
              </v-card>

              <v-btn
                v-if="participants.length < MAX"
                class="mb-6"
                prepend-icon="mdi-account-plus-outline"
                variant="tonal"
                @click="addParticipant()"
              >
                Weitere Person anmelden
              </v-btn>

              <v-card class="mb-4" variant="flat">
                <v-card-item subtitle="Für Rückfragen und die Bestätigung" title="Kontakt" />

                <v-card-text>
                  <div class="form-grid">
                    <v-text-field
                      v-model="contact.name"
                      autocomplete="name"
                      class="full"
                      label="Dein Name"
                      :rules="[required]"
                    />

                    <v-text-field
                      v-model="contact.email"
                      autocomplete="email"
                      label="E-Mail"
                      :rules="[validEmail]"
                      type="email"
                    />

                    <v-text-field v-model="contact.phone" autocomplete="tel" label="Telefon (für Notfälle)" type="tel" />

                    <v-textarea
                      v-model="comment"
                      auto-grow
                      class="full"
                      label="Anmerkungen"
                      rows="2"
                    />
                    <!-- not shown; only bots fill it -->
                    <input
                      v-model="website"
                      aria-hidden="true"
                      autocomplete="off"
                      class="hp"
                      name="website"
                      tabindex="-1"
                    >

                    <v-checkbox
                      v-model="consent"
                      class="full"
                      hide-details="auto"
                      :rules="[(v: boolean) => v || 'Bitte zustimmen']"
                    >
                      <template #label>
                        <span>
                          Ich bin einverstanden, dass diese Angaben zur Vorbereitung und Durchführung des Termins gespeichert werden.
                          <a
                            v-if="data.organization.privacy_url"
                            class="text-primary"
                            :href="data.organization.privacy_url"
                            rel="noopener"
                            target="_blank"
                            @click.stop
                          >Datenschutzhinweise</a>
                        </span>
                      </template>
                    </v-checkbox>

                    <!-- Art. 9 DSGVO: diet and allergies are health data and need their own, explicit consent -->
                    <v-checkbox
                      v-if="dietField || data.allergies"
                      v-model="healthConsent"
                      class="full"
                      hide-details="auto"
                      label="Ich willige ein, dass die Angaben zu Ernährung und Allergien (Gesundheitsdaten) für die Betreuung bei diesem Termin verarbeitet werden. Sie werden verschlüsselt gespeichert, nur die Verantwortlichen des Termins sehen sie. Die Einwilligung kann ich jederzeit widerrufen."
                      :rules="[(v: boolean) => v || !healthGiven || 'Ohne Einwilligung können wir Ernährung und Allergien nicht speichern – bitte zustimmen oder die Angaben leeren']"
                    />
                  </div>
                </v-card-text>
              </v-card>

              <v-alert v-if="submitError" class="mb-4" type="error" variant="tonal">{{ submitError }}</v-alert>

              <div class="d-flex flex-wrap align-center ga-4 mb-12">
                <v-btn
                  color="primary"
                  :loading="busy"
                  prepend-icon="mdi-send"
                  size="large"
                  type="submit"
                  variant="flat"
                >
                  {{ participants.length === 1 ? 'Anmelden' : `${participants.length} Personen anmelden` }}
                </v-btn>

                <span v-if="data.event.fee" class="text-body-large">
                  Kosten: {{ participants.length }} × {{ formatEuro(data.event.fee) }} = <strong>{{ formatEuro(participants.length * data.event.fee) }}</strong>
                </span>
              </div>
            </v-form>

            <!-- the signature: asked after the form is complete; the registration is only sent with it -->
            <v-dialog v-model="signing" max-width="640" persistent>
              <v-card data-test="signature-dialog" title="Unterschrift">
                <v-card-text>
                  <p class="mb-3">
                    Bitte unterschreibe mit dem Finger, dem Stift oder der Maus. Deine Unterschrift wird verschlüsselt gespeichert und ist nur
                    für die Administration und die Stammesführung sichtbar.
                  </p>

                  <SignaturePad ref="pad" @change="padEmpty = $event" />
                </v-card-text>

                <v-card-actions class="flex-wrap ga-2 px-4 pb-4">
                  <v-btn data-test="signature-back" :disabled="busy" @click="signing = false">Zurück</v-btn>

                  <v-btn
                    data-test="signature-clear"
                    :disabled="busy || padEmpty"
                    @click="pad?.clear()"
                  >Neu</v-btn>

                  <v-spacer />

                  <v-btn
                    class="flex-grow-1 flex-sm-grow-0"
                    color="primary"
                    data-test="signature-submit"
                    :disabled="padEmpty"
                    :loading="busy"
                    variant="flat"
                    @click="send"
                  >Unterschreiben und absenden</v-btn>
                </v-card-actions>
              </v-card>
            </v-dialog>
          </template>

          <PrivacyLinks v-if="data" :imprint-url="data.organization.imprint_url" :privacy-url="data.organization.privacy_url" />
        </div>
      </v-container>
    </v-main>
  </v-app>
</template>

<script lang="ts" setup>
  import type { MePerson, RegistrationField, RegistrationStatus } from '@/types/db'
  import type { EditableField } from '@/types/fields'
  import type { Point } from '@/utils/geo'
  import { computed, defineAsyncComponent, nextTick, onMounted, reactive, ref } from 'vue'
  import { useRoute } from 'vue-router'
  import { useTheme } from 'vuetify'
  import FieldInput from '@/components/members/FieldInput.vue'
  import PrivacyLinks from '@/components/PrivacyLinks.vue'
  import PublicAccountMenu from '@/components/PublicAccountMenu.vue'
  import SignaturePad from '@/components/SignaturePad.vue'
  import { useConfig } from '@/config'
  import { accessToken, currentUser } from '@/plugins/auth'
  import { supabase } from '@/plugins/supabase'
  import { applyBranding } from '@/plugins/vuetify'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'
  import { formatRange } from '@/utils/events'
  import { formatDateTime, formatEuro, plainText } from '@/utils/format'
  import { loadSensitive, type SensitiveValues } from '@/utils/sensitive'

  const PlaceMap = defineAsyncComponent(() => import('@/components/map/PlaceMap.vue'))

  interface PublicRegistration {
    event: {
      title: string
      starts_at: string
      ends_at: string | null
      all_day: boolean
      location: string
      point: Point | null
      description: string
      info: string
      fee: number | null
      deadline: string | null
      closed: string | null
    }
    cover: { url: string, focus_y: number } | null
    /** members of the signed-in family who are invited to this event and not registered yet */
    suggested?: string[]
    organization: {
      id: string
      name: string
      title: string | null
      branding: { primary?: string, primary_dark?: string } | null
      privacy_url: string | null
      imprint_url: string | null
      /** false: the organization asks for no signature */
      signature?: boolean
    }
    fields: RegistrationField[]
    diet: { label: string, options: string[] } | null
    allergies: { label: string } | null
  }
  interface Participant {
    uid: number
    person_id: string | null
    first_name: string
    last_name: string
    birthday: string | null
    diet: string | null
    allergies: string | null
    answers: Record<string, unknown>
  }
  interface Result {
    participants: { first_name: string, last_name: string, status: RegistrationStatus }[]
    total: number | null
    mail_sent: boolean
  }

  const MAX = 10
  const EMAIL = /^[^@\s]+@[^\s@][^\s.@]*\.[^\s@]+$/

  const config = useConfig()
  const route = useRoute()
  const theme = useTheme()
  const session = useSessionStore()
  const slug = route.params.slug as string

  const data = ref<PublicRegistration | null>(null)
  const loading = ref(true)
  const loadError = ref('')
  const form = ref<{ validate: () => Promise<{ valid: boolean }> }>()
  const participants = ref<Participant[]>([])
  const contact = reactive({ name: '', email: '', phone: '' })
  const comment = ref('')
  const consent = ref(false)
  const healthConsent = ref(false)
  // something health-related was entered (the diet's first choice means "no restriction")
  const healthGiven = computed(() => participants.value.some(p => p.allergies?.trim() || (p.diet && p.diet !== defaultDiet())))
  const website = ref('')
  const busy = ref(false)
  const submitError = ref('')
  const result = ref<Result | null>(null)
  const family = ref<MePerson[]>([])
  const signing = ref(false)
  const padEmpty = ref(true)
  const pad = ref<InstanceType<typeof SignaturePad> | null>(null)
  const registeredIds = ref(new Set<string>())
  let nextUid = 1

  const required = (v: string) => !!v?.trim() || 'Bitte ausfüllen'
  const validEmail = (v: string) => EMAIL.test(v?.trim() ?? '') || 'Bitte eine gültige E-Mail-Adresse'

  const dietField = computed<EditableField | null>(() => data.value?.diet
    ? { key: 'diet', label: data.value.diet.label, type: data.value.diet.options.length > 0 ? 'select' : 'text', options: data.value.diet.options, required: false }
    : null)
  // the diet starts at the first choice ("keine Einschränkung"), members' at their stored value
  const defaultDiet = () => data.value?.diet?.options[0] ?? ''

  function blankAnswers (): Record<string, unknown> {
    return Object.fromEntries((data.value?.fields ?? []).map(f => [f.key, f.type === 'boolean' ? false : null]))
  }

  function addParticipant (p: Partial<Participant> = {}) {
    participants.value.push({
      uid: nextUid++, person_id: null, first_name: '', last_name: participants.value[0]?.last_name ?? '', birthday: null,
      diet: defaultDiet(), allergies: '', answers: blankAnswers(), ...p,
    })
  }

  const isPicked = (id: string) => participants.value.some(p => p.person_id === id)

  async function toggleMember (m: MePerson) {
    if (isPicked(m.id)) {
      participants.value = participants.value.filter(p => p.person_id !== m.id)
      if (participants.value.length === 0) {
        addParticipant()
      }
      return
    }
    const { data: row } = await supabase.from('persons')
      .select('id, first_name, last_name, birthday')
      .eq('id', m.id)
      .maybeSingle()
    // health data are encrypted; sms-api decrypts them for the family
    const health = (await loadSensitive(data.value!.organization.id, { ids: [m.id], sections: ['health'], purpose: 'Anmeldung' })
      .catch(() => ({} as Record<string, SensitiveValues>)))[m.id]?.health as Record<string, string> | undefined ?? {}
    const filled: Partial<Participant> = {
      person_id: m.id, first_name: row?.first_name ?? m.first_name, last_name: row?.last_name ?? m.last_name,
      birthday: row?.birthday ?? null, diet: health.diet || defaultDiet(), allergies: health.allergies ?? '',
    }
    // replace an untouched empty form instead of adding another one
    const empty = participants.value.findIndex(p => !p.person_id && !p.first_name.trim())
    if (empty === -1) {
      addParticipant(filled)
    } else {
      participants.value[empty] = { ...participants.value[empty]!, ...filled }
    }
  }

  /** signed in: offer the own family and fill in the contact */
  async function loadFamily (orgId: string) {
    try {
      const user = await currentUser()
      if (!user) {
        return
      }
      if (!session.me) {
        await session.load()
      }
      family.value = session.actors.filter(p => p.organization_id === orgId)
      contact.name ||= session.name
      contact.email ||= session.email
      if (family.value.length === 0) {
        return
      }
      const { data: rows } = await supabase.from('event_registrations')
        .select('person_id, events!inner(registration_slug)')
        .eq('events.registration_slug', slug)
        .neq('status', 'cancelled')
        .in('person_id', family.value.map(p => p.id))
      registeredIds.value = new Set((rows ?? []).map(r => r.person_id as string))
      // the invited members are filled in right away (the others stay one click away)
      for (const id of data.value?.suggested ?? []) {
        const member = family.value.find(p => p.id === id)
        if (member && !registeredIds.value.has(id) && !isPicked(id)) {
          await toggleMember(member)
        }
      }
    } catch (error) {
      // the form works without
      console.warn(error)
    }
  }

  // the form is checked first, then the signature is asked for
  async function submit () {
    submitError.value = ''
    if (!(await form.value?.validate())?.valid) {
      return
    }
    // an organization may do without the signature (Verwaltung → Organisation)
    if (data.value?.organization.signature === false) {
      await send()
      return
    }
    padEmpty.value = true
    signing.value = true
    await nextTick()
    pad.value?.clear()
  }

  async function send () {
    const signed = data.value?.organization.signature !== false
    const signature = signed ? pad.value?.dataUrl() : undefined
    if (signed && !signature) {
      return
    }
    busy.value = true
    try {
      result.value = await api<Result>(`/public/registrations/${encodeURIComponent(slug)}`, {
        method: 'POST',
        body: JSON.stringify({
          contact, comment: comment.value, consent: consent.value, health_consent: healthConsent.value, website: website.value, signature,
          participants: participants.value.map(({ uid: _uid, ...p }) => healthConsent.value ? p : { ...p, diet: '', allergies: '' }),
        }),
      })
      signing.value = false
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (error) {
      signing.value = false
      submitError.value = error instanceof ApiError ? error.message : 'Die Anmeldung hat nicht geklappt. Bitte versuch es noch einmal.'
    } finally {
      busy.value = false
    }
  }

  function restart () {
    for (const p of result.value?.participants ?? []) {
      const member = participants.value.find(x => x.first_name === p.first_name && x.last_name === p.last_name)?.person_id
      if (member) {
        registeredIds.value.add(member)
      }
    }
    result.value = null
    participants.value = []
    consent.value = false
    healthConsent.value = false
    comment.value = ''
    addParticipant()
    load()
  }

  async function load () {
    // signed in: the server also names the invited members of the family
    const user = await currentUser().catch(() => null)
    const token = user ? await accessToken().catch(() => null) : null
    const res = await fetch(`/api/public/registrations/${encodeURIComponent(slug)}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) {
      loadError.value = body.error ?? 'Diese Anmeldung gibt es nicht.'
      return
    }
    data.value = body as PublicRegistration
  }

  onMounted(async () => {
    try {
      await load()
      if (data.value) {
        applyBranding(theme, data.value.organization.branding ?? undefined)
        document.title = `Anmeldung: ${data.value.event.title} – ${data.value.organization.name}`
        addParticipant()
        await loadFamily(data.value.organization.id)
      }
    } catch {
      loadError.value = 'Die Anmeldung konnte nicht geladen werden.'
    } finally {
      loading.value = false
    }
  })
</script>

<style scoped>
.hp {
  position: absolute;
  left: -10000px;
  width: 1px;
  height: 1px;
  opacity: 0;
}
</style>
