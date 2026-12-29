<template>
  <v-container max-width="1400">
    <PageTitle back :title="person ? fullName(person) : 'Mitglied'" />

    <div v-if="loading" class="d-flex justify-center pt-8">
      <v-progress-linear
        color="primary"
        height="6"
        indeterminate
        rounded
        style="max-width: 200px;"
      />
    </div>

    <v-card v-else-if="!person" class="pa-6 text-center" variant="flat">
      <v-icon class="mb-2" color="medium-emphasis" icon="mdi-account-question-outline" size="48" />
      <p class="text-medium-emphasis">Diese Person gibt es nicht, oder du darfst sie nicht sehen.</p>
    </v-card>

    <template v-else>
      <v-card class="mb-4" variant="flat">
        <v-card-text class="d-flex flex-wrap align-center ga-4">
          <AvatarEditor
            v-if="canEdit"
            :organization-id="person.organization_id"
            :person-id="person.id"
            :photo-path="person.photo_path"
            @changed="path => { person!.photo_path = path; if (actable) session.load() }"
          >
            <template #activator="{ props }">
              <v-badge
                v-bind="props"
                bordered
                class="clickable"
                color="primary"
                icon="mdi-camera-outline"
                location="bottom end"
                offset-x="6"
                offset-y="6"
              >
                <PersonAvatar :first-name="person.first_name" :last-name="person.last_name" :photo-path="person.photo_path" :size="72" />
              </v-badge>
            </template>
          </AvatarEditor>

          <PersonAvatar
            v-else
            :first-name="person.first_name"
            :last-name="person.last_name"
            :photo-path="person.photo_path"
            :size="72"
          />

          <div class="flex-grow-1 text-body-large">
            <div v-if="person.birthday">{{ age(person.birthday) }} Jahre</div>

            <div class="text-medium-emphasis">
              {{ person.member_no ? `Mitgliedsnummer ${person.member_no}` : 'Keine Mitgliedsnummer' }}
            </div>
          </div>

          <ChangeHistoryDialog
            v-if="canSeeHistory"
            v-model="historyOpen"
            :names="householdNames"
            :subject-id="person.id"
            subject-type="person"
            :title="fullName(person)"
          />

          <div class="d-flex flex-wrap ga-2">
            <StatusChip :status="person.status" />

            <GroupChip
              v-for="m in person.group_memberships"
              :key="m.group_id"
              :group-id="m.group_id"
              :leader="m.function === 'leader'"
            />

            <v-chip
              v-if="photoCount > 0"
              prepend-icon="mdi-image-multiple-outline"
              :to="{ name: 'member-photos', params: { id: person.id } }"
              variant="tonal"
            >
              {{ photoCount }} {{ photoCount === 1 ? 'Foto' : 'Fotos' }}
            </v-chip>
          </div>

          <v-menu v-if="canSeeHistory || canExport">
            <template #activator="{ props }">
              <v-btn
                v-bind="props"
                aria-label="Weitere Aktionen"
                data-test="person-menu"
                icon="mdi-dots-vertical"
                variant="text"
              />
            </template>

            <v-list density="compact">
              <v-list-item
                v-if="canSeeHistory"
                prepend-icon="mdi-history"
                title="Änderungen"
                @click="historyOpen = true"
              />

              <v-list-item
                v-if="canExport"
                :disabled="exporting"
                prepend-icon="mdi-file-download-outline"
                subtitle="Alles über diese Person herunterladen"
                title="Datenauskunft"
                @click="exportData"
              />
            </v-list>
          </v-menu>
        </v-card-text>
      </v-card>

      <MasonryGrid>
        <v-card key="general" variant="flat">
          <v-card-item>
            <v-card-title>Allgemein</v-card-title>

            <template v-if="canEdit" #append>
              <SectionEditDialog :groups="generalGroups" :initial="generalValues" :on-save="saveGeneral" title="Allgemein" />
            </template>
          </v-card-item>

          <v-card-text>
            <FieldList :fields="generalDisplay" :values="generalValues" />
          </v-card-text>
        </v-card>

        <v-card v-if="healthVisible" key="health" variant="flat">
          <v-card-item>
            <v-card-title>Gesundheit</v-card-title>

            <template v-if="healthEditable" #append>
              <v-btn
                v-if="hasHealth"
                aria-label="Gesundheitsangaben löschen"
                data-test="health-erase"
                icon="mdi-delete-outline"
                :loading="erasing"
                size="small"
                variant="text"
                @click="eraseHealth"
              />

              <SectionEditDialog
                :groups="[{ fields: organization.fieldsOf('health') }]"
                :initial="details.health"
                :on-save="v => saveDetails('health', v)"
                title="Gesundheit"
              />
            </template>
          </v-card-item>

          <v-card-text>
            <FieldList :fields="organization.fieldsOf('health')" :values="details.health" />
          </v-card-text>
        </v-card>

        <HouseholdsCard
          key="households"
          :can-manage="session.can('persons.write')"
          :can-open="session.can('persons.read')"
          :households="households"
          :person-id="person.id"
        />

        <EmergencyContacts
          v-if="healthVisible"
          key="emergency"
          :editable="healthEditable"
          :organization-id="person.organization_id"
          :person-id="person.id"
        />

        <PersonAwards
          key="awards"
          :can-award="session.can('awards.write') || leads"
          :organization-id="person.organization_id"
          :person-id="person.id"
          :person-name="person.first_name"
          @changed="historyVersion++"
        />

        <PersonFiles v-if="session.can('documents.read')" key="files" :person-id="person.id" />

        <PersonClearance v-if="session.can('documents.read')" key="clearance" :person-id="person.id" />

        <PersonRegistrations key="registrations" :person-id="person.id" />

        <PersonAttendance v-if="session.can('attendance.read') || leads" key="attendance" :person-id="person.id" />

        <PersonPhotos
          :key="`photos-${person.photo_consent}`"
          :consent="person.photo_consent"
          :person-id="person.id"
          :person-name="person.first_name"
        />

        <PersonHistory :key="`history-${historyVersion}`" :person-id="person.id" :person-name="person.first_name" />

        <LoginCard
          v-if="session.can('persons.write')"
          key="login"
          :default-email="person.email"
          :person-id="person.id"
          @changed="load"
        />

        <v-card v-if="bankVisible" key="bank" variant="flat">
          <v-card-item>
            <v-card-title>Bankverbindung</v-card-title>

            <template v-if="bankEditable" #append>
              <SectionEditDialog
                :groups="[{ fields: organization.fieldsOf('bank') }]"
                :initial="details.bank"
                :on-save="v => saveDetails('bank', v)"
                title="Bankverbindung"
              />
            </template>
          </v-card-item>

          <v-card-text>
            <FieldList :fields="organization.fieldsOf('bank')" :values="details.bank" />
          </v-card-text>
        </v-card>
      </MasonryGrid>
    </template>
  </v-container>
</template>

<script lang="ts" setup>
  import type { GroupMembership, HouseholdRole, HouseholdWithMembers, Person } from '@/types/db'
  import type { EditableField } from '@/types/fields'
  import { computed, onMounted, reactive, ref } from 'vue'
  import { useRoute } from 'vue-router'
  import PersonAwards from '@/components/awards/PersonAwards.vue'
  import ChangeHistoryDialog from '@/components/ChangeHistoryDialog.vue'
  import GroupChip from '@/components/groups/GroupChip.vue'
  import MasonryGrid from '@/components/MasonryGrid.vue'
  import AvatarEditor from '@/components/members/AvatarEditor.vue'
  import EmergencyContacts from '@/components/members/EmergencyContacts.vue'
  import FieldList from '@/components/members/FieldList.vue'
  import HouseholdsCard from '@/components/members/HouseholdsCard.vue'
  import LoginCard from '@/components/members/LoginCard.vue'
  import PersonAttendance from '@/components/members/PersonAttendance.vue'
  import PersonAvatar from '@/components/members/PersonAvatar.vue'
  import PersonClearance from '@/components/members/PersonClearance.vue'
  import PersonFiles from '@/components/members/PersonFiles.vue'
  import PersonHistory from '@/components/members/PersonHistory.vue'
  import PersonPhotos from '@/components/members/PersonPhotos.vue'
  import PersonRegistrations from '@/components/members/PersonRegistrations.vue'
  import SectionEditDialog from '@/components/members/SectionEditDialog.vue'
  import StatusChip from '@/components/members/StatusChip.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { STATUS_LABELS } from '@/types/db'
  import { api, apiDownload, ApiError } from '@/utils/api'
  import { age, fullName } from '@/utils/format'
  import { loadSensitive, saveSensitive } from '@/utils/sensitive'

  type LoadedPerson = Person & {
    group_memberships: Pick<GroupMembership, 'group_id' | 'function' | 'since'>[]
    household_members: Array<{ role: HouseholdRole, household: HouseholdWithMembers | null }>
  }

  const route = useRoute()
  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notify = useNotify()

  const loading = ref(true)
  const photoCount = ref(0)
  // the history reloads after changes on this page
  const historyVersion = ref(0)
  const person = ref<LoadedPerson | null>(null)
  const details = reactive<Record<'health' | 'bank', Record<string, unknown>>>({ health: {}, bank: {} })

  const id = computed(() => route.params.id as string)
  const actable = computed(() => session.canActFor(id.value))
  const leads = computed(() => person.value?.group_memberships.some(m => session.ledGroups.has(m.group_id)) ?? false)
  const canEdit = computed(() => session.can('persons.write') || actable.value)
  // the database filters what is shown; the button only hides for viewers who can't see anything
  const canSeeHistory = computed(() => session.can('persons.read') || actable.value || leads.value)
  const householdNames = computed(() => new Map(
    (person.value?.household_members ?? []).flatMap(m => (m.household ? [[m.household.id, m.household.name] as const] : [])),
  ))
  const healthVisible = computed(() => session.can('health.read') || actable.value || leads.value)
  const healthEditable = computed(() => session.can('health.write') || actable.value)
  const bankVisible = computed(() => session.can('bank.read') || actable.value)
  const bankEditable = computed(() => session.can('bank.write') || actable.value)

  const households = computed(() => (person.value?.household_members ?? [])
    .filter((m): m is { role: HouseholdRole, household: HouseholdWithMembers } => !!m.household))

  // fixed columns of a person, shown and edited like configured fields
  function field (key: string, label: string, type: EditableField['type'] = 'text', extra: Partial<EditableField> = {}): EditableField {
    return { key, label, type, options: [], required: false, ...extra }
  }
  const baseFields: EditableField[] = [
    field('first_name', 'Vorname', 'text', { required: true }),
    field('last_name', 'Nachname', 'text', { required: true }),
    field('nickname', 'Fahrtenname'),
    field('birthday', 'Geburtstag', 'date'),
    field('birthplace', 'Geburtsort'),
    field('nationality', 'Staatsangehörigkeit'),
    field('email', 'E-Mail', 'email'),
    field('phone', 'Telefon', 'tel'),
    field('mobile', 'Mobil', 'tel'),
    field('photo_consent', 'Fotoerlaubnis: Website', 'boolean'),
    field('photo_consent_social', 'Fotoerlaubnis: Social Media', 'boolean'),
    field('photo_consent_print', 'Fotoerlaubnis: Print', 'boolean'),
  ]
  const membershipFields: EditableField[] = [
    field('status', 'Status', 'select', {
      required: true,
      items: Object.entries(STATUS_LABELS).map(([value, { label }]) => ({ value, title: label })),
    }),
    field('member_no', 'Mitgliedsnummer', 'number', { readonly: true, hint: 'Vom SMS vergeben, nicht änderbar' }),
    field('member_since', 'Mitglied seit', 'date'),
    field('member_until', 'Mitglied bis', 'date'),
  ]
  const customFields = computed(() => organization.fieldsOf('general'))

  const generalDisplay = computed(() => [
    ...baseFields.slice(3),
    ...customFields.value,
    { key: 'member_since', label: 'Mitglied seit', type: 'date' as const },
  ])
  const generalGroups = computed(() => [
    { fields: [...baseFields, ...customFields.value] },
    ...(session.can('persons.write') ? [{ title: 'Mitgliedschaft', fields: membershipFields }] : []),
  ])
  const generalValues = computed<Record<string, unknown>>(() => person.value
    ? { ...person.value.custom, ...person.value }
    : {})

  async function load () {
    const { data, error } = await supabase.from('persons')
      .select(`*, group_memberships(group_id, function, since),
        household_members(role, household:households(*, household_members(role, person:persons(id, first_name, last_name, mobile, email, photo_path))))`)
      .eq('id', id.value)
      .maybeSingle()
    if (error) {
      notify.error(describeError(error))
    }
    person.value = data as LoadedPerson | null
    historyVersion.value++
    // tags are only visible to the family and those who tag, so for everybody else this is 0 and the chip stays away
    const tags = await supabase.from('photo_faces').select('id', { count: 'exact', head: true }).eq('person_id', id.value).eq('confirmed', true)
    photoCount.value = tags.count ?? 0
    details.health = {}
    details.bank = {}
    if (person.value && (healthVisible.value || bankVisible.value)) {
      // encrypted: sms-api decrypts what this user may see (and logs it)
      try {
        const sensitive = await loadSensitive(person.value.organization_id, {
          ids: [id.value], sections: [...(healthVisible.value ? ['health' as const] : []), ...(bankVisible.value ? ['bank' as const] : [])],
          purpose: 'Mitgliedsseite',
        })
        Object.assign(details, sensitive[id.value] ?? {})
      } catch (error) {
        notify.error(error instanceof ApiError ? error.message : 'Gesundheits- und Bankdaten konnten nicht geladen werden.')
      }
    }
    loading.value = false
  }

  async function saveGeneral (values: Record<string, unknown>): Promise<boolean> {
    const columns = [...baseFields, ...(session.can('persons.write') ? membershipFields : [])].filter(f => !f.readonly).map(f => f.key)
    const row: Record<string, unknown> = Object.fromEntries(columns.map(k => [k, values[k] ?? null]))
    row.custom = { ...person.value!.custom, ...Object.fromEntries(customFields.value.map(f => [f.key, values[f.key] ?? null])) }
    const { error } = await supabase.from('persons').update(row).eq('id', id.value)
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success('Gespeichert')
    await Promise.all([load(), actable.value ? session.load() : null])
    return true
  }

  async function saveDetails (section: 'health' | 'bank', values: Record<string, unknown>): Promise<boolean> {
    try {
      details[section] = await saveSensitive(id.value, section, { ...details[section], ...values })
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Speichern fehlgeschlagen.')
      return false
    }
    historyVersion.value++
    notify.success('Gespeichert')
    return true
  }

  // consent withdrawn (Art. 7 (3) DSGVO): the whole health section at once; sms-api logs it without values
  const hasHealth = computed(() => Object.values(details.health).some(v => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0)))
  const erasing = ref(false)
  async function eraseHealth () {
    if (!(await confirm({
      title: `Gesundheitsangaben von ${person.value!.first_name} löschen`,
      text: 'Zum Beispiel, wenn die Einwilligung widerrufen wurde. Alle Angaben der Karte „Gesundheit“ werden gelöscht, die Notfallkontakte bleiben.',
      action: 'Löschen',
    }))) {
      return
    }
    erasing.value = true
    try {
      await api(`/sensitive/persons/${id.value}/health`, { method: 'DELETE' })
      details.health = {}
      historyVersion.value++
      notify.success('Gesundheitsangaben gelöscht')
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Löschen fehlgeschlagen.')
    } finally {
      erasing.value = false
    }
  }

  // Art. 15 DSGVO: everything about the person, for the family and the member administration
  const historyOpen = ref(false)
  const canExport = computed(() => session.can('persons.write') || actable.value)
  const exporting = ref(false)
  async function exportData () {
    exporting.value = true
    try {
      await apiDownload(`/privacy/persons/${id.value}/export`, 'datenauskunft.json')
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Herunterladen fehlgeschlagen.')
    } finally {
      exporting.value = false
    }
  }

  onMounted(load)
</script>
