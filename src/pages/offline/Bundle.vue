<template>
  <v-app>
    <OfflineBar :back="{ name: 'offline' }">
      <v-btn
        v-if="data"
        class="mr-2"
        data-test="offline-lock"
        prepend-icon="mdi-lock-outline"
        variant="text"
        @click="offline.lock()"
      >Sperren</v-btn>
    </OfflineBar>

    <v-main>
      <OfflineOutboxBanner />

      <v-container max-width="900">
        <!-- not (any more) on this device -->
        <EmptyState
          v-if="offline.loaded && !record"
          class="mt-8"
          icon="mdi-briefcase-off-outline"
          text="Diese Fahrtenmappe ist nicht (mehr) auf diesem Gerät: abgelaufen, gelöscht oder gesperrt."
        />

        <!-- locked: only what the list shows -->
        <v-card v-else-if="record && !offline.unlocked" class="mt-4 pa-2 text-center" data-test="offline-locked" variant="flat">
          <v-icon class="mt-4" color="primary" icon="mdi-briefcase-lock-outline" size="56" />
          <v-card-title class="font-Quicksand text-wrap">{{ record.title }}</v-card-title>

          <v-card-subtitle class="text-wrap">
            {{ formatRange({ starts_at: record.startsAt, ends_at: record.endsAt, all_day: record.allDay }) }} · {{ record.persons }} Personen
          </v-card-subtitle>

          <v-card-text>Die Fahrtenmappe ist verschlüsselt. Zum Öffnen bestätigst du mit deinem Passkey (Fingerabdruck, Gesicht oder Geräte-PIN).</v-card-text>

          <v-alert
            v-if="error"
            class="mx-4 text-left"
            data-test="offline-unlock-error"
            density="compact"
            type="error"
            variant="tonal"
          >{{ error }}</v-alert>

          <v-card-actions class="justify-center pb-4">
            <v-btn
              color="primary"
              data-test="offline-unlock"
              :loading="unlocking"
              prepend-icon="mdi-fingerprint"
              size="large"
              variant="flat"
              @click="unlock"
            >Mit Passkey entsperren</v-btn>
          </v-card-actions>
        </v-card>

        <!-- unlocked but this bundle does not open with the passkey -->
        <v-card v-else-if="record && !data" class="mt-4" variant="flat">
          <v-card-item prepend-icon="mdi-alert-outline" title="Lässt sich nicht öffnen">
            <v-card-subtitle class="text-wrap">Sie wurde mit einem anderen Passkey gespeichert. Lösche sie und speichere sie neu, solange du online bist.</v-card-subtitle>
          </v-card-item>

          <v-card-actions><v-btn color="error" prepend-icon="mdi-delete-outline" variant="text" @click="removeIt">Vom Gerät löschen</v-btn></v-card-actions>
        </v-card>

        <template v-else-if="data">
          <div class="mt-2 mb-4">
            <h1 class="text-headline-medium font-Quicksand" data-test="offline-title">{{ data.event.title }}</h1>

            <div class="text-medium-emphasis">
              {{ formatRange(data.event) }} · Stand {{ formatDateTime(data.created_at) }} · gültig bis {{ formatDateTime(data.valid_until) }}
            </div>
          </div>

          <v-tabs v-model="tab" class="mb-4" color="primary">
            <v-tab data-test="offline-tab-people" prepend-icon="mdi-account-multiple-outline" value="people">Teilnehmende ({{ data.participants.length }})</v-tab>
            <v-tab data-test="offline-tab-attendance" prepend-icon="mdi-account-check-outline" value="attendance">Anwesenheit ({{ present }}/{{ data.participants.length }})</v-tab>
            <v-tab data-test="offline-tab-incidents" prepend-icon="mdi-clipboard-pulse-outline" value="incidents">Vorfälle ({{ incidents.length }})</v-tab>
            <v-tab data-test="offline-tab-event" prepend-icon="mdi-calendar-outline" value="event">Termin</v-tab>
          </v-tabs>

          <v-window v-model="tab">
            <v-window-item value="people">
              <v-card variant="flat">
                <div class="d-flex flex-wrap align-center ga-2 pa-4 pb-0">
                  <SearchField v-model="query" placeholder="Name suchen" />
                  <v-spacer />

                  <v-chip
                    v-if="warned > 0"
                    color="warning"
                    prepend-icon="mdi-alert-outline"
                    size="small"
                    variant="tonal"
                  >{{ warned }} mit Allergien/Medikamenten</v-chip>
                </div>

                <v-list lines="two">
                  <v-list-item
                    v-for="p in people"
                    :key="p.key"
                    data-test="offline-participant"
                    @click="show(p.person)"
                  >
                    <template #prepend>
                      <v-avatar class="mr-1" color="primary" variant="tonal">
                        <v-img v-if="p.person.photo" alt="" :src="p.person.photo" />
                        <span v-else>{{ initials(p.person) }}</span>
                      </v-avatar>
                    </template>

                    <v-list-item-title>
                      {{ p.person.first_name }} {{ p.person.last_name }}
                      <span v-if="p.person.nickname" class="text-medium-emphasis">„{{ p.person.nickname }}“</span>
                    </v-list-item-title>

                    <v-list-item-subtitle>
                      <span v-if="p.person.birthday">{{ age(p.person.birthday) }} Jahre</span>
                      <span v-if="p.warnings.length > 0" class="text-warning"> · {{ p.warnings.join(', ') }}</span>
                    </v-list-item-subtitle>

                    <template #append>
                      <v-chip v-if="p.person.guest" class="mr-2" size="x-small" variant="tonal">Gast</v-chip>
                      <v-icon v-if="p.warnings.length > 0" color="warning" icon="mdi-alert-outline" />
                    </template>
                  </v-list-item>

                  <v-list-item v-if="people.length === 0" class="text-medium-emphasis" title="Niemand gefunden." />
                </v-list>
              </v-card>
            </v-window-item>

            <v-window-item value="attendance">
              <v-card variant="flat">
                <v-card-text class="pb-0 text-medium-emphasis">
                  Wer ist da? Wird gesendet, sobald es eine Verbindung gibt; bis dahin steht „wartet“ daneben.
                </v-card-text>

                <v-list density="compact">
                  <v-list-item
                    v-for="p in all"
                    :key="p.key"
                    data-test="offline-attendance"
                    :subtitle="offline.pendingRefs.has(p.key) ? 'wartet auf Verbindung' : undefined"
                    :title="`${p.person.first_name} ${p.person.last_name}`"
                  >
                    <template #append>
                      <v-checkbox-btn
                        :aria-label="`${p.person.first_name} ${p.person.last_name} ist da`"
                        color="success"
                        :model-value="p.person.attended === true"
                        @update:model-value="setAttended(p.person, !!$event)"
                      />
                    </template>
                  </v-list-item>
                </v-list>
              </v-card>
            </v-window-item>

            <v-window-item value="incidents">
              <v-card variant="flat">
                <v-card-actions>
                  <v-btn
                    color="primary"
                    data-test="offline-incident-add"
                    prepend-icon="mdi-plus"
                    variant="flat"
                    @click="adding = true"
                  >Vorfall eintragen</v-btn>
                </v-card-actions>

                <v-list lines="three">
                  <v-list-item
                    v-for="i in incidents"
                    :key="i.id"
                    data-test="offline-incident"
                    prepend-icon="mdi-note-text-outline"
                    :subtitle="[formatDateTime(i.occurred_at), i.person_name, offline.pendingRefs.has(i.id) ? 'wartet auf Verbindung' : ''].filter(Boolean).join(' · ')"
                  >
                    <div class="text-body-medium" style="white-space: pre-line;">{{ i.text ?? 'nicht lesbar' }}</div>
                  </v-list-item>

                  <v-list-item v-if="incidents.length === 0" class="text-medium-emphasis" title="Noch nichts eingetragen." />
                </v-list>
              </v-card>
            </v-window-item>

            <v-window-item value="event">
              <v-card variant="flat">
                <v-card-text class="d-flex flex-column ga-3 text-body-large">
                  <div class="d-flex ga-3">
                    <v-icon color="primary" icon="mdi-calendar-outline" />
                    <span>{{ formatRange(data.event) }}</span>
                  </div>

                  <div v-if="data.event.location" class="d-flex ga-3">
                    <v-icon color="primary" icon="mdi-map-marker-outline" />

                    <div>
                      <div>{{ data.event.location }}</div>
                      <RouteButton v-if="point" class="ml-n2 mt-1" :label="data.event.location" :point="point" />
                    </div>
                  </div>

                  <div v-if="data.event.groups.length > 0" class="d-flex ga-3">
                    <v-icon color="primary" icon="mdi-account-group-outline" />
                    <span>{{ data.event.groups.join(', ') }}</span>
                  </div>

                  <p v-if="data.event.description" style="white-space: pre-line;">{{ plainText(data.event.description) }}</p>
                </v-card-text>

                <v-card-actions>
                  <v-btn color="error" prepend-icon="mdi-delete-outline" variant="text" @click="removeIt">Vom Gerät löschen</v-btn>
                </v-card-actions>
              </v-card>
            </v-window-item>
          </v-window>

          <OfflinePersonDialog v-model="detail" :bundle="data" :person="selected" />
          <OfflineIncidentDialog v-model="adding" :on-save="addIncident" :participants="data.participants" />
        </template>
      </v-container>
    </v-main>
  </v-app>
</template>

<script lang="ts" setup>
  // A Fahrtenmappe (#284), offline or online: locked until the passkey confirms, then the participants (whom to call, health,
  // registration, photo consent), attendance and incidents (#285, sent once there is a connection) and the event. Nothing here
  // comes from the server.
  import type { IncidentInput, OfflineParticipant } from '@/types/offline'
  import { computed, onMounted, ref } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import RouteButton from '@/components/map/RouteButton.vue'
  import OfflineBar from '@/components/offline/OfflineBar.vue'
  import OfflineIncidentDialog from '@/components/offline/OfflineIncidentDialog.vue'
  import OfflineOutboxBanner from '@/components/offline/OfflineOutboxBanner.vue'
  import OfflinePersonDialog from '@/components/offline/OfflinePersonDialog.vue'
  import EmptyState from '@/components/ui/EmptyState.vue'
  import SearchField from '@/components/ui/SearchField.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { useOfflineStore } from '@/stores/offline'
  import { formatRange } from '@/utils/events'
  import { age, formatDateTime, plainText } from '@/utils/format'
  import { hasPoint } from '@/utils/geo'
  import { initials, participantKey, warnings } from '@/utils/offlineView'
  import { matchesQuery } from '@/utils/search'

  const route = useRoute()
  const router = useRouter()
  const offline = useOfflineStore()
  const notify = useNotify()
  const id = computed(() => String(route.params.id))
  const record = computed(() => offline.records.find(r => r.id === id.value) ?? null)
  const data = computed(() => offline.opened.get(id.value) ?? null)

  const tab = ref('people')
  const query = ref('')
  const unlocking = ref(false)
  const error = ref('')
  const detail = ref(false)
  const selected = ref<OfflineParticipant | null>(null)

  const all = computed(() => (data.value?.participants ?? []).map((person, i) => ({
    key: participantKey(person) || String(i),
    person,
    warnings: warnings(person, data.value!),
  })))
  const people = computed(() => all.value.filter(p => matchesQuery(query.value, [p.person.first_name, p.person.last_name, p.person.nickname])))
  const present = computed(() => all.value.filter(p => p.person.attended === true).length)
  const incidents = computed(() => (data.value?.incidents ?? []).toSorted((a, b) => b.occurred_at.localeCompare(a.occurred_at)))
  const adding = ref(false)
  const warned = computed(() => all.value.filter(p => p.warnings.length > 0).length)
  const point = computed(() => {
    const e = data.value?.event
    const p = { lat: e?.location_lat, lon: e?.location_lon }
    return hasPoint(p) ? p : null
  })

  async function unlock () {
    unlocking.value = true
    error.value = ''
    try {
      await offline.unlock()
    } catch (error_) {
      error.value = error_ instanceof Error ? error_.message : String(error_)
    } finally {
      unlocking.value = false
    }
  }

  async function setAttended (p: OfflineParticipant, attended: boolean) {
    try {
      await offline.setAttendance(id.value, p, attended)
    } catch (error_) {
      notify.error(error_ instanceof Error ? error_.message : String(error_))
    }
  }

  async function addIncident (input: IncidentInput) {
    try {
      await offline.addIncident(id.value, input)
      return true
    } catch (error_) {
      notify.error(error_ instanceof Error ? error_.message : String(error_))
      return false
    }
  }

  function show (p: OfflineParticipant) {
    selected.value = p
    detail.value = true
  }

  async function removeIt () {
    if (!(await confirm({ title: 'Fahrtenmappe vom Gerät löschen?', text: 'Solange du online bist, kannst du sie auf der Seite des Termins neu speichern.', action: 'Löschen' }))) {
      return
    }
    await offline.remove(id.value)
    await router.replace({ name: 'offline' })
  }

  onMounted(() => offline.load())
</script>
