<template>
  <v-container max-width="900">
    <PageTitle :back="{ name: 'households' }" :title="household?.name ?? 'Haushalt'">
      <v-menu v-if="household && session.can('persons.write')">
        <template #activator="{ props: menu }">
          <v-btn v-bind="menu" aria-label="Mehr" icon="mdi-dots-vertical" variant="text" />
        </template>

        <v-list density="compact">
          <v-list-item base-color="error" prepend-icon="mdi-delete-outline" title="Haushalt löschen" @click="remove" />
        </v-list>
      </v-menu>
    </PageTitle>

    <PeopleTabs />

    <EmptyState v-if="missing" icon="mdi-home-off-outline" text="Diesen Haushalt gibt es nicht (mehr) oder du darfst ihn nicht sehen." />

    <template v-else-if="household">
      <v-card class="mb-4" variant="flat">
        <v-card-item title="Haushalt">
          <template #append>
            <HouseholdDialog v-if="session.can('persons.write')" :household="household" :organization-id="household.organization_id" @changed="load" />
          </template>
        </v-card-item>

        <v-card-text>
          <div v-if="address" class="d-flex ga-2 mb-2">
            <v-icon color="medium-emphasis" icon="mdi-map-marker-outline" size="small" />
            <span class="flex-grow-1" style="white-space: pre-line;">{{ address }}</span>

            <RouteButton
              v-if="point"
              icon
              :label="household.name"
              :point="point"
            />
          </div>

          <PlaceMap
            v-if="point"
            class="mb-3"
            :height="160"
            :markers="[{ ...point, label: household.name }]"
            :zoom="16"
          />

          <div class="d-flex flex-wrap ga-2">
            <v-chip
              v-if="household.phone"
              :href="`tel:${household.phone}`"
              prepend-icon="mdi-phone-outline"
              size="small"
              variant="tonal"
            >{{ household.phone }}</v-chip>

            <v-chip
              v-if="household.email"
              :href="`mailto:${household.email}`"
              prepend-icon="mdi-email-outline"
              size="small"
              variant="tonal"
            >{{ household.email }}</v-chip>
          </div>

          <p v-if="!address && !household.phone && !household.email" class="text-medium-emphasis">Noch keine Adresse eingetragen.</p>
        </v-card-text>
      </v-card>

      <v-card class="mb-4" variant="flat">
        <v-card-item title="Personen" />

        <v-list v-if="members.length > 0" class="pa-0 bg-transparent">
          <v-list-item
            v-for="m in members"
            :key="m.person.id"
            :subtitle="ROLE_LABELS[m.role]"
            :title="`${m.person.first_name} ${m.person.last_name}`"
            :to="{ name: 'member', params: { id: m.person.id } }"
          >
            <template #prepend>
              <PersonAvatar
                class="mr-3"
                :first-name="m.person.first_name"
                :last-name="m.person.last_name"
                :photo-path="m.person.photo_path"
                :size="32"
              />
            </template>

            <template #append>
              <div class="d-flex ga-1">
                <v-btn
                  v-if="m.person.mobile"
                  aria-label="Anrufen"
                  :href="`tel:${m.person.mobile}`"
                  icon="mdi-phone-outline"
                  size="small"
                  variant="text"
                  @click.stop
                />

                <v-btn
                  v-if="m.person.email"
                  aria-label="E-Mail schreiben"
                  :href="`mailto:${m.person.email}`"
                  icon="mdi-email-outline"
                  size="small"
                  variant="text"
                  @click.stop
                />

                <v-menu v-if="session.can('persons.write')">
                  <template #activator="{ props: menu }">
                    <v-btn
                      v-bind="menu"
                      aria-label="Mehr"
                      icon="mdi-dots-vertical"
                      size="small"
                      variant="text"
                      @click.prevent
                    />
                  </template>

                  <v-list density="compact">
                    <v-list-item
                      v-for="(label, key) in ROLE_LABELS"
                      :key="key"
                      :active="m.role === key"
                      :title="`Rolle: ${label}`"
                      @click="setRole(m.person.id, key)"
                    />

                    <template v-if="m.role === 'child'">
                      <v-divider />
                      <v-list-item prepend-icon="mdi-home-heart" title="Eigenen Haushalt anlegen" @click="startMoveOut(m.person)" />
                    </template>

                    <v-divider />
                    <v-list-item prepend-icon="mdi-account-remove-outline" title="Aus dem Haushalt nehmen" @click="removeMember(m.person)" />
                  </v-list>
                </v-menu>
              </div>
            </template>
          </v-list-item>
        </v-list>

        <v-card-text v-else class="text-medium-emphasis">Niemand im Haushalt.</v-card-text>

        <v-card-actions v-if="session.can('persons.write')">
          <FormDialog
            v-model="addOpen"
            :on-submit="addMember"
            submit-text="Hinzufügen"
            :title="`Person zu „${household.name}“ hinzufügen`"
            @open="loadCandidates"
          >
            <template #activator="{ props: activator }">
              <v-btn v-bind="activator" prepend-icon="mdi-account-plus-outline" variant="text">Person hinzufügen</v-btn>
            </template>

            <div class="form-grid">
              <v-autocomplete
                v-model="addPersonId"
                class="full"
                :item-title="(p: Candidate) => `${p.last_name}, ${p.first_name}`"
                item-value="id"
                :items="candidates"
                label="Person"
                no-data-text="Niemand gefunden."
                :rules="[(v: string | null) => !!v || 'Bitte eine Person wählen']"
              />

              <v-select v-model="addRole" class="full" :items="roleItems" label="Rolle" />
            </div>
          </FormDialog>
        </v-card-actions>
      </v-card>

      <v-card variant="flat">
        <v-card-item subtitle="Logins, die für die Kinder dieses Haushalts handeln, ohne selbst Mitglied zu sein" title="Logins" />

        <v-card-text>
          <p class="mb-2">{{ logins === 0 ? 'Keine Logins mit diesem Haushalt verknüpft.' : `${logins} ${logins === 1 ? 'Login' : 'Logins'} verknüpft.` }}</p>

          <v-btn
            v-if="session.can('persons.write') || session.can('org.admin')"
            prepend-icon="mdi-shield-account-outline"
            size="small"
            :to="{ name: 'admin-logins' }"
            variant="tonal"
          >Unter „Zugänge & Rollen“ verwalten</v-btn>
        </v-card-text>
      </v-card>

      <FormDialog
        v-model="moveOpen"
        :on-submit="moveOut"
        submit-text="Eigenen Haushalt anlegen"
        :title="`${moveName}: eigener Haushalt`"
      >
        <p class="mb-3">
          {{ moveName }} bekommt einen eigenen Haushalt als erwachsene Person und ist danach nicht mehr als Kind in der Familie
          eingetragen. Die Eltern sehen die Daten dann nicht mehr; einen eigenen Login gibt es unter „Login“.
        </p>

        <p class="mb-3 text-medium-emphasis">
          Alles andere bleibt bei {{ moveName }}: Gruppen, Anmeldungen und Teilnahmen, Fotos, Gesundheitsdaten und der Verlauf.
        </p>

        <v-checkbox v-model="keepAddress" density="compact" hide-details label="Adresse der Familie übernehmen" />
        <v-checkbox v-model="guardiansAsContacts" density="compact" hide-details label="Eltern als Notfallkontakte eintragen" />
      </FormDialog>
    </template>
  </v-container>
</template>

<script lang="ts" setup>
  // One household: address, persons (add, remove, role), linked logins. The only place where households are edited.
  import type { HouseholdRole, HouseholdWithMembers } from '@/types/db'
  import type { Point } from '@/utils/geo'
  import { computed, defineAsyncComponent, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import FormDialog from '@/components/FormDialog.vue'
  import HouseholdDialog from '@/components/households/HouseholdDialog.vue'
  import RouteButton from '@/components/map/RouteButton.vue'
  import PersonAvatar from '@/components/members/PersonAvatar.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import PeopleTabs from '@/components/PeopleTabs.vue'
  import EmptyState from '@/components/ui/EmptyState.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { hasPoint, searchPlaces } from '@/utils/geo'
  import { ROLE_LABELS } from '@/utils/households'

  const PlaceMap = defineAsyncComponent(() => import('@/components/map/PlaceMap.vue'))

  type Candidate = { id: string, first_name: string, last_name: string }

  const route = useRoute()
  const router = useRouter()
  const session = useSessionStore()
  const notify = useNotify()

  const household = ref<HouseholdWithMembers | null>(null)
  const logins = ref(0)
  const missing = ref(false)

  // guardians first; persons hidden by access rules come back as null
  const members = computed(() => (household.value?.household_members ?? [])
    .filter((m): m is { role: HouseholdRole, person: NonNullable<typeof m.person> } => !!m.person)
    .toSorted((a, b) => (a.role === 'guardian' ? 0 : 1) - (b.role === 'guardian' ? 0 : 1)))

  const address = computed(() => {
    const h = household.value
    return h ? [h.street, [h.zip, h.city].filter(Boolean).join(' ')].filter(Boolean).join('\n') : ''
  })

  // the stored point, or one looked up for the address (and stored, for those who may edit)
  const found = ref<Point | null>(null)
  const point = computed<Point | null>(() => household.value && hasPoint(household.value) ? { lat: household.value.lat, lon: household.value.lon } : found.value)

  async function load () {
    const id = String(route.params.id)
    const { data } = await supabase.from('households')
      .select('*, household_members(role, person:persons(id, first_name, last_name, mobile, email, photo_path)), household_logins(count)')
      .eq('id', id)
      .maybeSingle()
    if (!data) {
      missing.value = true
      return
    }
    const { household_logins: l, ...rest } = data as unknown as HouseholdWithMembers & { household_logins: Array<{ count: number }> }
    household.value = rest
    logins.value = l[0]?.count ?? 0
    missing.value = false
    await lookupPoint()
  }

  async function lookupPoint () {
    const h = household.value
    found.value = null
    if (!h || hasPoint(h) || !h.street || !(h.zip || h.city)) {
      return
    }
    const places = await searchPlaces(`${h.street}, ${h.zip} ${h.city}`).catch(() => [])
    // only a hit in the same town counts (no guessing somewhere else)
    const hit = places.find(p => p.street && ((h.zip && p.zip === h.zip) || (h.city && p.city.toLowerCase() === h.city.toLowerCase())))
    if (!hit) {
      return
    }
    found.value = { lat: hit.lat, lon: hit.lon }
    if (session.can('persons.write')) {
      await supabase.from('households').update({ lat: hit.lat, lon: hit.lon }).eq('id', h.id)
    }
  }

  watch(() => route.params.id, load, { immediate: true })

  const roleItems = Object.entries(ROLE_LABELS).map(([value, title]) => ({ value, title }))
  const addOpen = ref(false)
  const addPersonId = ref<string | null>(null)
  const addRole = ref<HouseholdRole>('child')
  const candidates = ref<Candidate[]>([])

  async function loadCandidates () {
    addPersonId.value = null
    addRole.value = 'child'
    const inside = new Set(members.value.map(m => m.person.id))
    const { data } = await supabase.from('persons').select('id, first_name, last_name').eq('organization_id', household.value!.organization_id).neq('status', 'former').order('last_name')
    candidates.value = ((data ?? []) as Candidate[]).filter(p => !inside.has(p.id))
  }

  async function addMember (): Promise<boolean> {
    const h = household.value!
    const { error } = await supabase.from('household_members').insert({
      organization_id: h.organization_id, household_id: h.id, person_id: addPersonId.value, role: addRole.value,
    })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success('Zum Haushalt hinzugefügt')
    await load()
    return true
  }

  async function setRole (personId: string, role: HouseholdRole) {
    const { error } = await supabase.from('household_members').update({ role }).eq('household_id', household.value!.id).eq('person_id', personId)
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Rolle geändert')
    await load()
  }

  async function removeMember (person: Candidate) {
    const h = household.value!
    if (!(await confirm({ title: `${person.first_name} ${person.last_name} aus „${h.name}“ nehmen`, action: 'Entfernen' }))) {
      return
    }
    const { error } = await supabase.from('household_members').delete().eq('household_id', h.id).eq('person_id', person.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Entfernt')
    await load()
  }

  async function remove () {
    const h = household.value!
    const n = members.value.length
    if (!(await confirm({
      title: `Haushalt „${h.name}“ löschen`,
      text: n > 0 ? `Die ${n === 1 ? 'Person bleibt' : `${n} Personen bleiben`} als Mitglied${n === 1 ? '' : 'er'} erhalten, nur der Haushalt (Adresse, Zuordnung, Logins) wird gelöscht.` : undefined,
      action: 'Löschen',
    }))) {
      return
    }
    const { error } = await supabase.from('households').delete().eq('id', h.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Haushalt gelöscht')
    await router.replace({ name: 'households' })
  }

  const moveOpen = ref(false)
  const movePerson = ref<Candidate | null>(null)
  const moveName = computed(() => movePerson.value?.first_name ?? '')
  const keepAddress = ref(true)
  const guardiansAsContacts = ref(true)

  function startMoveOut (person: Candidate) {
    movePerson.value = person
    keepAddress.value = true
    guardiansAsContacts.value = true
    moveOpen.value = true
  }

  async function moveOut (): Promise<boolean> {
    const { error } = await supabase.rpc('make_independent', {
      person: movePerson.value!.id, keep_address: keepAddress.value, guardians_as_contacts: guardiansAsContacts.value,
    })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success(`${movePerson.value!.first_name} hat jetzt einen eigenen Haushalt`)
    await load()
    return true
  }
</script>
