<template>
  <v-container max-width="1400">
    <PageTitle title="Mein Konto" />

    <v-tabs
      v-if="session.persons.length > 0"
      class="mb-4"
      color="primary"
      data-test="account-tabs"
      :model-value="tab"
      @update:model-value="goTab($event as string)"
    >
      <v-tab data-test="tab-account" value="account">Konto</v-tab>
      <v-tab data-test="tab-history" value="history">{{ session.actors.length > 1 ? 'Verlauf der Familie' : 'Mein Verlauf' }}</v-tab>
    </v-tabs>

    <FamilyHistory v-if="tab === 'history'" v-model:selected="historyPerson" />

    <v-row v-else>
      <v-col cols="12" md="6">
        <v-card class="h-100" variant="flat">
          <v-card-item :subtitle="session.email" :title="session.name || 'Dein Login'">
            <template #prepend>
              <!-- a login that is one member: that member's picture, changed right here (#60); household logins keep the initials -->
              <AvatarEditor
                v-if="session.selfPerson"
                :organization-id="session.selfPerson.organization_id"
                :person-id="session.selfPerson.id"
                :photo-path="session.selfPerson.photo_path"
                @changed="session.load()"
              >
                <template #activator="{ props }">
                  <v-badge
                    v-bind="props"
                    bordered
                    class="clickable"
                    color="primary"
                    data-test="account-avatar-edit"
                    icon="mdi-camera-outline"
                    location="bottom end"
                    offset-x="4"
                    offset-y="4"
                  >
                    <PersonAvatar
                      :first-name="session.selfPerson.first_name"
                      :last-name="session.selfPerson.last_name"
                      :photo-path="session.selfPerson.photo_path"
                      :size="48"
                    />
                  </v-badge>
                </template>
              </AvatarEditor>

              <v-avatar v-else color="primary" size="48" variant="tonal">
                <span class="text-title-medium">{{ initials }}</span>
              </v-avatar>
            </template>
          </v-card-item>

          <v-list>
            <v-list-item
              prepend-icon="mdi-email-edit-outline"
              subtitle="Dein Name und die Adresse, mit der du dich anmeldest"
              title="Name und E-Mail-Adresse ändern"
              @click="openFlow('profile')"
            />

            <v-list-item
              prepend-icon="mdi-lock-reset"
              title="Passwort ändern"
              @click="openFlow('password')"
            />

            <v-list-item
              prepend-icon="mdi-shield-key-outline"
              subtitle="Authenticator-App, Sicherheitsschlüssel, Wiederherstellungscodes"
              title="Zweiter Faktor"
              @click="openFlow('security')"
            />

            <v-list-item
              v-if="google"
              data-test="google-link"
              :href="google"
              prepend-icon="mdi-google"
              subtitle="Danach kannst du dich auch mit deinem Google-Konto anmelden"
              title="Mit Google verbinden"
            />

            <v-list-item prepend-icon="mdi-logout-variant" subtitle="Alle Geräte müssen sich neu anmelden" title="Auf allen Geräten abmelden" @click="signOutEverywhere" />
          </v-list>
        </v-card>
      </v-col>

      <v-col cols="12" md="6">
        <v-card class="h-100" title="Ich verwalte" variant="flat">
          <v-card-subtitle class="px-4 pb-2 text-wrap">
            {{ session.mode === 'self'
              ? 'Du handelst für dich selbst: Daten, Fotos und Anmeldungen betreffen nur dich.'
              : 'Du handelst für den Haushalt: Daten, Fotos und Anmeldungen für dich und deine Kinder.' }}
          </v-card-subtitle>

          <v-card-text v-if="session.hasOthers" class="pb-0">
            <v-btn-toggle
              color="primary"
              data-test="mode-toggle"
              density="comfortable"
              divided
              mandatory
              :model-value="session.mode"
              variant="outlined"
              @update:model-value="session.setMode($event)"
            >
              <v-btn data-test="mode-self" prepend-icon="mdi-account-outline" value="self">Für mich</v-btn>
              <v-btn data-test="mode-household" prepend-icon="mdi-home-account" value="household">Als Haushalt</v-btn>
            </v-btn-toggle>
          </v-card-text>

          <v-card-text v-if="session.persons.length === 0" class="text-medium-emphasis">
            Dein Login gehört noch zu keinem Mitglied und keinem Haushalt. Wer die Mitglieder verwaltet, kann ihn verknüpfen.
          </v-card-text>

          <v-list v-else lines="three">
            <v-list-item
              v-for="p in session.actors"
              :key="p.id"
              :to="{ name: 'member', params: { id: p.id } }"
            >
              <template #prepend>
                <PersonAvatar class="mr-3" :first-name="p.first_name" :last-name="p.last_name" :photo-path="p.photo_path" />
              </template>

              <v-list-item-title>{{ p.first_name }} {{ p.last_name }}<span v-if="p.self" class="text-medium-emphasis"> (du)</span></v-list-item-title>

              <v-list-item-subtitle class="mt-1">
                <span class="d-inline-flex flex-wrap ga-1 align-center">
                  <GroupChip v-for="m in groupsOf[p.id] ?? []" :key="m.group_id" :group-id="m.group_id" :leader="m.function === 'leader'" />
                  <span v-if="(groupsOf[p.id] ?? []).length === 0" class="text-medium-emphasis">in keiner Gruppe</span>
                </span>
              </v-list-item-subtitle>

              <template #append>
                <v-icon icon="mdi-chevron-right" />
              </template>
            </v-list-item>
          </v-list>

          <v-card-text v-if="session.households.length > 0" class="text-body-small text-medium-emphasis pt-0">
            Über {{ session.households.length === 1 ? 'den Haushalt' : 'die Haushalte' }}
            {{ session.households.map(h => `„${h.name}“`).join(', ') }} verknüpft.
          </v-card-text>
        </v-card>
      </v-col>

      <v-col v-if="myRoles.length > 0" cols="12">
        <v-card variant="flat">
          <v-card-item subtitle="Was du in der Verwaltung des Stammes darfst" title="Deine Rollen" />

          <v-card-text class="pt-0">
            <div class="d-flex flex-wrap ga-2">
              <v-chip v-for="r in myRoles" :key="r.key" :color="r.color" variant="tonal">{{ r.name }}</v-chip>
            </div>

            <p v-if="session.isLeader" class="mt-3">Du leitest {{ session.ledGroups.size === 1 ? 'eine Gruppe' : `${session.ledGroups.size} Gruppen` }}.</p>
          </v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12">
        <MyTickets />
      </v-col>

      <v-col cols="12">
        <WebsiteConsent />
      </v-col>

      <v-col cols="12">
        <MyOfflineBundles />
      </v-col>

      <v-col cols="12">
        <v-card variant="flat">
          <v-card-item subtitle="Alles landet in deinem Benachrichtigungs-Center (die Glocke oben rechts). Hier wählst du, was zusätzlich als Push auf deine Geräte oder als E-Mail an deine Adresse kommt. Ob dieses Gerät Mitteilungen anzeigen darf, stellst du in den Einstellungen ein." title="Benachrichtigungen" />

          <v-list lines="two">
            <v-list-item subtitle="Der Hauptschalter: aus = keine Push-Nachrichten, auf keinem Gerät" title="Mitteilungen aufs Handy">
              <template #prepend>
                <v-icon icon="mdi-bell-outline" />
              </template>

              <template #append>
                <v-switch
                  aria-label="Mitteilungen aufs Handy"
                  color="primary"
                  density="compact"
                  hide-details
                  :loading="saving === 'push'"
                  :model-value="prefs.push"
                  @update:model-value="v => change('push', !!v)"
                />
              </template>
            </v-list-item>
          </v-list>

          <v-table class="notification-kinds" density="comfortable">
            <thead>
              <tr>
                <th>Art</th>
                <th class="text-center">Push</th>
                <th class="text-center">E-Mail</th>
              </tr>
            </thead>

            <tbody>
              <tr v-for="k in NOTIFICATION_KINDS" :key="k.key" :data-kind="k.key">
                <td class="py-2">
                  <div class="d-flex align-center ga-3">
                    <v-icon class="d-none d-sm-flex" :icon="k.icon" />

                    <div>
                      <div>{{ k.title }}</div>
                      <div class="text-body-small text-medium-emphasis">{{ k.hint }}</div>
                    </div>
                  </div>
                </td>

                <td v-for="channel in CHANNELS" :key="channel" class="text-center">
                  <v-switch
                    :aria-label="`${k.title}: ${channel === 'push' ? 'Push' : 'E-Mail'}`"
                    class="d-inline-flex"
                    color="primary"
                    :data-channel="channel"
                    density="compact"
                    :disabled="channel === 'push' && !prefs.push"
                    hide-details
                    :loading="saving === preferenceKey(channel, k.key)"
                    :model-value="channelOn(stored, channel, k.key)"
                    @update:model-value="v => change(preferenceKey(channel, k.key), !!v)"
                  />
                </td>
              </tr>
            </tbody>
          </v-table>

          <v-list lines="two">
            <v-list-item subtitle="Newsletter des Stammes an deine Adresse und die deiner Familie" title="Rundmails per E-Mail">
              <template #prepend>
                <v-icon icon="mdi-email-newsletter" />
              </template>

              <template #append>
                <v-switch
                  aria-label="Rundmails per E-Mail"
                  color="primary"
                  density="compact"
                  hide-details
                  :loading="saving === 'newsletter'"
                  :model-value="prefs.newsletter"
                  @update:model-value="v => change('newsletter', !!v)"
                />
              </template>
            </v-list-item>
          </v-list>

          <v-card-actions class="px-4 pb-4">
            <v-btn prepend-icon="mdi-cog-outline" :to="{ name: 'settings' }" variant="text">Einstellungen dieses Geräts</v-btn>
          </v-card-actions>
        </v-card>
      </v-col>

      <v-col cols="12">
        <v-card variant="flat">
          <v-card-item prepend-icon="mdi-shield-lock-outline" title="Datenschutz" />

          <v-card-text>
            <p class="mb-2">
              Gesundheits- und Bankdaten werden verschlüsselt gespeichert und sind nur für dich, deine Familie und die zuständigen Verantwortlichen
              sichtbar; jeder Zugriff wird protokolliert. Du kannst jederzeit Auskunft über alle gespeicherten Daten bekommen.
            </p>

            <p v-if="privacy.contact" class="mb-0">Fragen zum Datenschutz, Berichtigung oder Löschung: {{ privacy.contact }}</p>
          </v-card-text>

          <v-card-actions class="px-4 pb-4 flex-wrap">
            <v-btn :loading="exporting" prepend-icon="mdi-file-download-outline" variant="tonal" @click="exportOwn">Meine Daten herunterladen</v-btn>

            <v-btn
              v-if="privacy.policy_url"
              :href="privacy.policy_url"
              prepend-icon="mdi-open-in-new"
              rel="noopener"
              target="_blank"
              variant="text"
            >Datenschutzhinweise</v-btn>

            <v-btn
              v-if="privacy.imprint_url"
              :href="privacy.imprint_url"
              prepend-icon="mdi-open-in-new"
              rel="noopener"
              target="_blank"
              variant="text"
            >Impressum</v-btn>
          </v-card-actions>
        </v-card>
      </v-col>
    </v-row>

    <AccountFlowDialog v-model="flowOpen" :action="flowAction" @changed="refreshProfile" />
  </v-container>
</template>

<script lang="ts" setup>
  // The login's own page: name, e-mail, password and second factor (Authentik's flows, run inside the app),
  // the persons it acts for (itself and the children of its households), the notification choices that apply on all devices, and a copy of all own data.
  import type { Role } from '@/types/db'
  import { computed, onMounted, reactive, ref } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import MyTickets from '@/components/feedback/MyTickets.vue'
  import AccountFlowDialog from '@/components/flow/AccountFlowDialog.vue'
  import GroupChip from '@/components/groups/GroupChip.vue'
  import AvatarEditor from '@/components/members/AvatarEditor.vue'
  import FamilyHistory from '@/components/members/FamilyHistory.vue'
  import PersonAvatar from '@/components/members/PersonAvatar.vue'
  import MyOfflineBundles from '@/components/offline/MyOfflineBundles.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import WebsiteConsent from '@/components/website/WebsiteConsent.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { googleUrl, useConfig } from '@/config'
  import { logout, renewProfile } from '@/plugins/auth'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, apiDownload, ApiError } from '@/utils/api'
  import { type Channel, channelOn, NOTIFICATION_KINDS, preferenceKey } from '@/utils/notificationKinds'

  // notification choices (#63): the master switch 'push', the newsletter, and per kind 'push:<kind>' / 'mail:<kind>'
  const CHANNELS: Channel[] = ['push', 'mail']

  const session = useSessionStore()
  // link a Google account to this login (#42); null when the installation has no Google sign-in
  const google = googleUrl(useConfig())
  const route = useRoute()
  const router = useRouter()
  const tab = computed(() => (route.name === 'history' && session.persons.length > 0 ? 'history' : 'account'))
  const historyPerson = ref<string | null>(null)
  const goTab = (name: string) => router.push({ name: name === 'history' ? 'history' : 'account' })
  const notify = useNotify()
  const roles = ref<Role[]>([])
  const myRoles = computed(() => roles.value.filter(r => session.org?.roles.includes(r.key)))
  const prefs = reactive({ push: true, newsletter: true })
  // the stored per-kind choices (missing = the default)
  const stored = ref<Record<string, boolean>>({})
  const saving = ref('')

  const initials = computed(() => (session.name || session.email).split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(s => s[0]!.toUpperCase()).join(''))
  // name/e-mail, password and second factors are Authentik's flows, run inside the app (#97)
  const flowOpen = ref(false)
  const flowAction = ref<'profile' | 'password' | 'security'>('profile')
  function openFlow (action: 'profile' | 'password' | 'security') {
    flowAction.value = action
    flowOpen.value = true
  }

  // Art. 15 DSGVO: everything about this login and the persons it acts for, as a file
  const privacy = computed(() => session.org?.settings?.privacy ?? {})
  const exporting = ref(false)
  async function exportOwn () {
    exporting.value = true
    try {
      await apiDownload('/privacy/me/export', 'meine-daten.json')
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Herunterladen fehlgeschlagen.')
    } finally {
      exporting.value = false
    }
  }

  async function signOutEverywhere () {
    if (!(await confirm({ title: 'Auf allen Geräten abmelden?', text: 'Auch hier. Danach meldest du dich überall neu an.', action: 'Abmelden' }))) {
      return
    }
    try {
      await api('/account/sessions/end', { method: 'POST' })
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
      return
    }
    await logout()
  }

  async function change (key: string, enabled: boolean) {
    saving.value = key
    const { error } = key === 'newsletter'
      ? await supabase.rpc('set_newsletter', { org: session.org!.id, enabled })
      : await supabase.from('account_preferences').upsert({ account_id: session.me!.account_id, key, enabled, updated_at: new Date().toISOString() })
    saving.value = ''
    if (error) {
      notify.error(describeError(error))
      return
    }
    if (key === 'push' || key === 'newsletter') {
      prefs[key] = enabled
    } else {
      stored.value = { ...stored.value, [key]: enabled }
    }
  }

  // the groups of the persons this login manages
  const groupsOf = ref<Record<string, Array<{ group_id: string, function: string }>>>({})
  async function loadGroups () {
    const ids = session.persons.map(p => p.id)
    if (ids.length === 0) {
      return
    }
    const { data } = await supabase.from('persons').select('id, group_memberships(group_id, function)').in('id', ids)
    groupsOf.value = Object.fromEntries(((data ?? []) as Array<{ id: string, group_memberships: Array<{ group_id: string, function: string }> }>)
      .map(p => [p.id, p.group_memberships]))
  }

  async function load () {
    loadGroups()
    if (session.org?.roles.length) {
      supabase.from('roles').select('*').eq('organization_id', session.org.id).order('sort').then(({ data }) => {
        roles.value = (data ?? []) as Role[]
      })
    }
    const [saved, newsletter] = await Promise.all([
      supabase.from('account_preferences').select('key, enabled'),
      supabase.rpc('newsletter_enabled', { org: session.org!.id }),
    ])
    const rows = (saved.data ?? []) as Array<{ key: string, enabled: boolean }>
    stored.value = Object.fromEntries(rows.filter(r => r.key.includes(':')).map(r => [r.key, r.enabled]))
    prefs.push = rows.find(r => r.key === 'push')?.enabled !== false
    prefs.newsletter = newsletter.data !== false
  }

  // after a change of the name or e-mail address: the tokens are renewed, so both are new
  async function refreshProfile () {
    const before = `${session.name}|${session.email}`
    await renewProfile()
    await session.load()
    if (`${session.name}|${session.email}` !== before) {
      notify.success('Dein Konto ist auf dem neuesten Stand')
    }
  }

  onMounted(() => {
    load()
    // from MfaDialog (#117): straight to setting up a second factor
    if (route.query['zweiter-faktor'] !== undefined) {
      openFlow('security')
    }
  })
</script>
