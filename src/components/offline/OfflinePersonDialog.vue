<template>
  <v-dialog v-model="open" max-width="560" scrollable>
    <v-card v-if="person" data-test="offline-person">
      <v-card-item>
        <template #prepend>
          <v-avatar color="primary" size="64" variant="tonal">
            <v-img v-if="person.photo" alt="" :src="person.photo" />
            <span v-else class="text-title-large">{{ initials(person) }}</span>
          </v-avatar>
        </template>

        <v-card-title class="text-wrap">{{ fullName(person) }}</v-card-title>

        <v-card-subtitle v-if="person.birthday">
          geboren {{ formatDate(person.birthday) }} · {{ age(person.birthday) }} Jahre
        </v-card-subtitle>

        <template #append><v-btn aria-label="Schließen" icon="mdi-close" variant="text" @click="open = false" /></template>
      </v-card-item>

      <v-card-text class="pt-0">
        <v-list density="compact">
          <template v-if="person.phone">
            <v-list-subheader>Telefon</v-list-subheader>
            <v-list-item :href="`tel:${tel(person.phone)}`" prepend-icon="mdi-phone-outline" :title="person.phone" />
          </template>

          <template v-if="person.guardians.length > 0">
            <v-list-subheader>Erziehungsberechtigte</v-list-subheader>

            <v-list-item
              v-for="g in person.guardians"
              :key="g.name"
              data-test="offline-guardian"
              :href="g.phone ? `tel:${tel(g.phone)}` : undefined"
              :prepend-icon="g.phone ? 'mdi-phone-outline' : 'mdi-account-outline'"
              :subtitle="g.phone || 'keine Telefonnummer'"
              :title="g.name"
            />
          </template>

          <template v-if="person.emergency_contacts.length > 0">
            <v-list-subheader>Notfallkontakte</v-list-subheader>

            <v-list-item
              v-for="c in person.emergency_contacts"
              :key="`${c.name}-${c.phone}`"
              data-test="offline-emergency"
              :href="c.phone ? `tel:${tel(c.phone)}` : undefined"
              :prepend-icon="c.phone ? 'mdi-phone-alert-outline' : 'mdi-account-outline'"
              :subtitle="[c.relation, c.phone].filter(Boolean).join(' · ')"
              :title="c.name"
            />
          </template>

          <template v-if="health.length > 0">
            <v-list-subheader>Gesundheit</v-list-subheader>

            <v-list-item v-for="h in health" :key="h.label" data-test="offline-health" :subtitle="h.label">
              <v-list-item-title class="text-wrap">{{ h.value }}</v-list-item-title>
            </v-list-item>
          </template>

          <template v-if="registration.length > 0">
            <v-list-subheader>Aus der Anmeldung</v-list-subheader>

            <v-list-item v-for="r in registration" :key="r.label" data-test="offline-registration" :subtitle="r.label">
              <v-list-item-title class="text-wrap">{{ r.value }}</v-list-item-title>
            </v-list-item>
          </template>

          <v-list-subheader>Fotoerlaubnis</v-list-subheader>

          <div class="d-flex flex-wrap ga-2 px-4 pb-2" data-test="offline-photo-consent">
            <template v-if="person.photo_consent">
              <v-chip
                v-for="c in consents"
                :key="c.key"
                :color="person.photo_consent[c.key] ? 'success' : 'error'"
                :prepend-icon="person.photo_consent[c.key] ? 'mdi-check' : 'mdi-close'"
                size="small"
                variant="tonal"
              >{{ c.label }}</v-chip>
            </template>

            <span v-else class="text-medium-emphasis">nicht bekannt (kein Mitglied)</span>
          </div>
        </v-list>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
  // One participant of a Fahrtenmappe (#284): whom to call, what to know about health, what the registration said, photos.
  import type { OfflineBundleData, OfflineParticipant } from '@/types/offline'
  import { computed } from 'vue'
  import { age, formatDate } from '@/utils/format'
  import { fieldValue, initials } from '@/utils/offlineView'

  const props = defineProps<{ person: OfflineParticipant | null, bundle: OfflineBundleData }>()
  const open = defineModel<boolean>({ default: false })

  const consents = [
    { key: 'website', label: 'Website' },
    { key: 'social', label: 'Social Media' },
    { key: 'print', label: 'Print' },
  ] as const

  const fullName = (p: OfflineParticipant) => (p.nickname ? `${p.first_name} „${p.nickname}“ ${p.last_name}` : `${p.first_name} ${p.last_name}`)
  const tel = (phone: string) => phone.replaceAll(/[^\d+]/g, '')

  const health = computed(() => props.bundle.fields
    .map(f => ({ label: f.label, value: fieldValue(f.type, props.person?.health[f.key]) }))
    .filter(h => h.value !== ''))

  const registration = computed(() => {
    const r = props.person?.registration
    if (!r) {
      return []
    }
    return [
      { label: 'Ernährung', value: r.diet ?? '' },
      { label: 'Allergien und Unverträglichkeiten', value: r.allergies ?? '' },
      ...props.bundle.event.registration_fields.map(f => ({ label: f.label, value: fieldValue('text', r.answers?.[f.key]) })),
    ].filter(x => x.value !== '')
  })
</script>
