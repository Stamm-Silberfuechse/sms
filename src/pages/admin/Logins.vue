<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'admin' }" title="Zugänge & Rollen" />

    <v-tabs v-model="tab" class="mb-4" color="primary">
      <v-tab value="logins">Zugänge</v-tab>

      <v-tab value="registrations">
        Freischaltungen
        <v-badge
          v-if="data?.pending"
          class="ml-2"
          color="primary"
          :content="data.pending"
          inline
        />
      </v-tab>
    </v-tabs>

    <RegistrationsList v-if="tab === 'registrations'" :items="registrations" @changed="load" />

    <template v-else>
      <v-alert class="mb-4" density="compact" type="info" variant="tonal">
        Rollen wirken spätestens nach 10 Minuten (beim nächsten Token).
        Einen Login für ein Mitglied legst du auf dessen Seite an; neue Registrierungen schaltest du unter „Freischaltungen“ frei.
      </v-alert>

      <v-card variant="flat">
        <div class="toolbar pa-4">
          <SearchField
            v-model="search"
            block
            placeholder="Suchen (Name, E-Mail, Mitglied)"
          />

          <v-select
            v-model="roleFilter"
            clearable
            hide-details
            item-title="name"
            item-value="key"
            :items="data?.roles ?? []"
            label="Rolle"
          />

          <v-select v-model="statusFilter" hide-details :items="STATUS_FILTERS" label="Status" />

          <v-menu :close-on-content-click="false" location="bottom end">
            <template #activator="{ props }">
              <v-btn
                v-bind="props"
                aria-label="Spalten"
                icon="mdi-view-column-outline"
                title="Spalten"
                variant="text"
              />
            </template>

            <v-list density="compact" min-width="220">
              <v-list-subheader>Spalten</v-list-subheader>

              <v-list-item v-for="c in OPTIONAL_COLUMNS" :key="c.key" :title="c.title" @click="toggleColumn(c.key)">
                <template #prepend>
                  <v-icon :color="hidden.includes(c.key) ? undefined : 'primary'" :icon="hidden.includes(c.key) ? 'mdi-circle-outline' : 'mdi-check-circle'" />
                </template>
              </v-list-item>
            </v-list>
          </v-menu>
        </div>

        <v-data-table
          v-model:expanded="expanded"
          class="logins"
          :headers="headers"
          item-value="account_id"
          :items="shown"
          :items-per-page="50"
          :items-per-page-options="[25, 50, 100, -1]"
          :loading="loading"
          loading-text="Lädt …"
          no-data-text="Keine Zugänge gefunden."
          :row-props="rowProps"
          show-expand
          :sort-by="[{ key: 'name', order: 'asc' }]"
          @click:row="(_e: unknown, { toggleExpand, internalItem }: any) => toggleExpand(internalItem)"
        >
          <template #[`item.name`]="{ item }">
            <div class="d-flex align-center ga-3 py-2">
              <v-avatar color="primary" size="36" variant="tonal">
                <span class="text-body-small">{{ initials(item) }}</span>
              </v-avatar>

              <div class="min-width-0">
                <div class="font-weight-medium">{{ item.name || item.email }}</div>
                <div v-if="hidden.includes('email') || mobile" class="text-body-small text-medium-emphasis text-truncate">{{ item.email }}</div>

                <!-- phones: the other columns move under the name -->
                <div v-if="mobile" class="d-flex flex-wrap ga-1 mt-1">
                  <v-chip :color="statusOf(item).color" :prepend-icon="statusOf(item).icon" size="x-small" variant="tonal">{{ statusOf(item).label }}</v-chip>

                  <v-chip
                    v-for="key in item.roles"
                    :key="key"
                    :color="roleByKey.get(key)?.color"
                    size="x-small"
                    variant="tonal"
                  >{{ roleByKey.get(key)?.name ?? key }}</v-chip>

                  <v-chip
                    v-for="p in item.persons"
                    :key="p.id"
                    prepend-icon="mdi-account-outline"
                    size="x-small"
                    variant="outlined"
                  >{{ p.name }}</v-chip>

                  <v-chip
                    v-for="h in item.households"
                    :key="h.id"
                    prepend-icon="mdi-home-outline"
                    size="x-small"
                    variant="outlined"
                  >{{ h.name }}</v-chip>
                </div>
              </div>
            </div>
          </template>

          <template #[`item.roles`]="{ item }">
            <div class="d-flex flex-wrap ga-1 py-1">
              <v-chip
                v-for="key in item.roles"
                :key="key"
                :color="roleByKey.get(key)?.color"
                size="small"
                variant="tonal"
              >{{ roleByKey.get(key)?.name ?? key }}</v-chip>

              <span v-if="item.roles.length === 0" class="text-medium-emphasis">–</span>
            </div>
          </template>

          <template #[`item.persons`]="{ item }">
            <div class="d-flex flex-wrap ga-1 py-1">
              <v-chip
                v-for="p in item.persons"
                :key="p.id"
                prepend-icon="mdi-account-outline"
                size="small"
                :title="p.former ? 'Ehemalig: nach der Karenzzeit (Standard 3 Monate nach dem Austritt) sieht dieser Login nichts mehr' : undefined"
                :to="{ name: 'member', params: { id: p.id } }"
                variant="outlined"
                @click.stop
              >
                {{ p.name }}
                <v-icon v-if="p.former" end icon="mdi-account-off-outline" size="small" />
              </v-chip>

              <v-chip
                v-for="h in item.households"
                :key="h.id"
                prepend-icon="mdi-home-outline"
                size="small"
                title="Haushalt: der Login verwaltet dessen Kinder"
                variant="outlined"
              >{{ h.name }}</v-chip>

              <v-chip
                v-if="item.person_deleted"
                color="error"
                data-test="person-deleted"
                prepend-icon="mdi-account-remove-outline"
                size="small"
                :title="`Die Person ${item.person_deleted.name} wurde am ${formatDate(item.person_deleted.at)} gelöscht. Den Login löscht die Authentik-Administration; danach hier als erledigt markieren.`"
                variant="tonal"
              >Person gelöscht</v-chip>

              <v-chip
                v-else-if="noMember(item)"
                color="warning"
                data-test="no-member"
                prepend-icon="mdi-account-alert-outline"
                size="small"
                title="Dieser Login ist mit keinem Mitglied und keinem Haushalt verknüpft"
                variant="tonal"
              >kein Mitglied</v-chip>
            </div>
          </template>

          <template #[`item.status`]="{ item }">
            <v-chip :color="statusOf(item).color" :prepend-icon="statusOf(item).icon" size="small" variant="tonal">{{ statusOf(item).label }}</v-chip>
          </template>

          <template #[`item.last_login`]="{ item }">
            <span :title="item.last_login ? formatDateTime(item.last_login) : ''">{{ ago(item.last_login) }}</span>
          </template>

          <template #[`item.joined`]="{ item }">{{ item.joined ? formatDate(item.joined) : '–' }}</template>

          <template #[`item.actions`]="{ item }">
            <div class="d-flex justify-end ga-1 flex-nowrap">
              <v-menu v-if="session.can('org.admin')" :close-on-content-click="false">
                <template #activator="{ props }">
                  <v-btn
                    v-bind="props"
                    :loading="busy === item.account_id"
                    prepend-icon="mdi-shield-account-outline"
                    size="small"
                    variant="text"
                    @click.stop
                  >Rollen</v-btn>
                </template>

                <v-list density="compact" min-width="240">
                  <v-list-subheader>Rollen von {{ item.name || item.email }}</v-list-subheader>

                  <v-list-item v-for="r in data!.roles" :key="r.key" :disabled="!r.assignable" @click="toggleRole(item, r.key)">
                    <template #prepend>
                      <v-checkbox-btn :color="r.color" :model-value="item.roles.includes(r.key)" readonly />
                    </template>

                    <v-list-item-title>{{ r.name }}</v-list-item-title>
                  </v-list-item>
                </v-list>
              </v-menu>

              <LoginDialog v-if="!item.superuser" :login="item" @changed="load">
                <template #activator="{ props }">
                  <v-btn
                    v-bind="props"
                    prepend-icon="mdi-cog-outline"
                    size="small"
                    variant="text"
                    @click.stop
                  >Verwalten</v-btn>
                </template>
              </LoginDialog>
            </div>
          </template>

          <template #expanded-row="{ columns, item }">
            <tr>
              <td class="py-4" :colspan="columns.length">
                <div class="details">
                  <span class="text-medium-emphasis">E-Mail</span><span>{{ item.email || '–' }}</span>
                  <span class="text-medium-emphasis">Registriert</span><span>{{ item.joined ? formatDateTime(item.joined) : '–' }}</span>
                  <span class="text-medium-emphasis">Letzte Anmeldung</span><span>{{ item.last_login ? formatDateTime(item.last_login) : 'noch nie' }}</span>
                  <span class="text-medium-emphasis">Status</span><span>{{ statusOf(item).hint }}</span>
                  <span class="text-medium-emphasis">Mitglieder</span>
                  <span>{{ item.persons.map(p => p.name).join(', ') || 'mit keinem Mitglied verknüpft (Login auf der Seite des Mitglieds anlegen)' }}</span>

                  <template v-if="item.person_deleted">
                    <span class="text-medium-emphasis">Person gelöscht</span>

                    <span>
                      {{ item.person_deleted.name }} am {{ formatDate(item.person_deleted.at) }}. Der Login besteht in Authentik weiter: dort
                      löschen (oder wieder mit einem Mitglied verknüpfen), dann
                      <v-btn
                        class="ml-1"
                        data-test="leftover-done"
                        :loading="busy === `leftover-${item.account_id}`"
                        prepend-icon="mdi-check"
                        size="small"
                        variant="tonal"
                        @click="leftoverDone(item)"
                      >Erledigt</v-btn>
                    </span>
                  </template>

                  <span class="text-medium-emphasis">Haushalte</span>

                  <HouseholdLinks
                    v-if="session.can('persons.write')"
                    :account-id="item.account_id"
                    :email="item.email"
                    :households="item.households"
                    @changed="load"
                  />

                  <span v-else>{{ item.households.map(h => h.name).join(', ') || '–' }}</span>
                </div>

                <div v-if="session.can('log.read')" class="mt-3">
                  <v-btn
                    prepend-icon="mdi-text-box-search-outline"
                    size="small"
                    :to="{ name: 'admin-log' }"
                    variant="tonal"
                  >Im Protokoll nachsehen</v-btn>
                </div>
              </td>
            </tr>
          </template>
        </v-data-table>
      </v-card>

      <v-card v-if="data && data.invitations.length > 0" class="mt-4" title="Offene Einladungen" variant="flat">
        <v-list lines="two">
          <v-list-item
            v-for="i in data.invitations"
            :key="i.id"
            :subtitle="`${i.email} · gültig bis ${formatDate(i.expires_at)}`"
            :title="`${i.first_name} ${i.last_name}`"
            :to="{ name: 'member', params: { id: i.person_id } }"
          >
            <template #append>
              <v-btn
                aria-label="Link kopieren"
                icon="mdi-content-copy"
                size="small"
                variant="text"
                @click.prevent="copy(i.link, 'Einladungslink kopiert')"
              />
            </template>
          </v-list-item>
        </v-list>
      </v-card>
    </template>
  </v-container>
</template>

<script lang="ts" setup>
  import { formatDistanceToNowStrict, parseISO } from 'date-fns'
  import { de } from 'date-fns/locale'
  import { computed, onMounted, ref } from 'vue'
  import { useRoute } from 'vue-router'
  import { useDisplay } from 'vuetify'
  import HouseholdLinks from '@/components/admin/HouseholdLinks.vue'
  import LoginDialog from '@/components/admin/LoginDialog.vue'
  import RegistrationsList, { type Registration } from '@/components/admin/RegistrationsList.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import SearchField from '@/components/ui/SearchField.vue'
  import { useClipboard } from '@/composables/clipboard'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'
  import { formatDate, formatDateTime } from '@/utils/format'

  interface Login {
    account_id: string
    name: string
    email: string
    last_login: string | null
    joined: string | null
    /** false: deactivated in Authentik */
    active: boolean
    blocked: boolean
    superuser: boolean
    roles: string[]
    persons: { id: string, name: string, former?: boolean }[]
    households: { id: string, name: string }[]
    /** the person this login belonged to was deleted (#27) */
    person_deleted?: { name: string, at: string }
  }
  interface Data {
    pending: number
    roles: { key: string, name: string, color: string, assignable: boolean }[]
    logins: Login[]
    invitations: { id: string, person_id: string, email: string, link: string, expires_at: string, first_name: string, last_name: string }[]
  }

  const session = useSessionStore()
  const notify = useNotify()
  const { copy } = useClipboard()
  const data = ref<Data | null>(null)
  const loading = ref(true)
  const busy = ref('')
  const search = ref('')
  const roleFilter = ref<string | null>(null)
  const statusFilter = ref<'all' | 'active' | 'blocked' | 'never' | 'nomember'>('all')
  const expanded = ref<string[]>([])

  const STATUS_FILTERS = [
    { value: 'all', title: 'Alle' }, { value: 'active', title: 'Aktiv' }, { value: 'blocked', title: 'Gesperrt oder deaktiviert' },
    { value: 'never', title: 'Noch nie angemeldet' }, { value: 'nomember', title: 'Ohne Mitglied' },
  ]
  const COLUMNS = [
    { title: 'Name', key: 'name', value: (l: Login) => l.name || l.email, sortable: true },
    { title: 'E-Mail', key: 'email', sortable: true },
    { title: 'Rollen', key: 'roles', sortable: false },
    { title: 'Mitglieder', key: 'persons', sortable: false },
    { title: 'Status', key: 'status', value: (l: Login) => statusOf(l).label, sortable: true },
    { title: 'Letzte Anmeldung', key: 'last_login', sortable: true, sortRaw: (a: Login, b: Login) => (a.last_login ?? '').localeCompare(b.last_login ?? '') },
    { title: 'Registriert', key: 'joined', sortable: true, sortRaw: (a: Login, b: Login) => (a.joined ?? '').localeCompare(b.joined ?? '') },
    { title: '', key: 'actions', sortable: false, align: 'end' as const },
  ]
  const OPTIONAL_COLUMNS = COLUMNS.filter(c => !['name', 'actions'].includes(c.key))
  const COLUMNS_KEY = 'sms-logins-hidden-columns'

  // hidden columns are remembered per browser
  function storedHidden (): string[] {
    try {
      return JSON.parse(localStorage.getItem(COLUMNS_KEY) ?? '["joined"]')
    } catch {
      return ['joined']
    }
  }
  const hidden = ref<string[]>(storedHidden())
  function toggleColumn (key: string) {
    hidden.value = hidden.value.includes(key) ? hidden.value.filter(k => k !== key) : [...hidden.value, key]
    try {
      localStorage.setItem(COLUMNS_KEY, JSON.stringify(hidden.value))
    } catch {
      // not remembered
    }
  }
  // on phones only the name (with everything else under it) and the actions
  const { smAndDown: mobile } = useDisplay()
  const headers = computed(() => mobile.value
    ? COLUMNS.filter(c => ['name', 'actions'].includes(c.key))
    : COLUMNS.filter(c => !hidden.value.includes(c.key)))

  function statusOf (l: Login) {
    if (l.superuser) {
      return { label: 'Administration', color: 'primary', icon: 'mdi-shield-crown-outline', hint: 'Administration in Authentik (wird dort verwaltet)' }
    }
    if (!l.active) {
      return { label: 'Deaktiviert', color: 'error', icon: 'mdi-account-off-outline', hint: 'In Authentik deaktiviert: kann sich nicht anmelden' }
    }
    if (l.blocked) {
      return { label: 'gesperrt', color: 'error', icon: 'mdi-lock-outline', hint: 'In dieser Organisation gesperrt: kann sich anmelden, sieht aber nichts' }
    }
    if (!l.last_login) {
      return { label: 'Noch nie angemeldet', color: undefined, icon: 'mdi-clock-outline', hint: 'Hat sich noch nie angemeldet' }
    }
    return { label: 'Aktiv', color: 'success', icon: 'mdi-check-circle-outline', hint: 'Kann sich anmelden' }
  }
  const rowProps = ({ item }: { item: Login }) => ({ class: item.blocked || !item.active ? 'dimmed' : undefined })
  const ago = (iso: string | null) => iso ? formatDistanceToNowStrict(parseISO(iso), { addSuffix: true, locale: de }) : 'noch nie'
  const route = useRoute()
  // the push for a new registration opens the tab "Freischaltungen"
  const tab = ref<'logins' | 'registrations'>(route.query.tab === 'freischaltungen' ? 'registrations' : 'logins')
  /** a login that belongs to no member and no household: highlighted, it can't see anything of its own */
  const noMember = (l: Login) => l.persons.length === 0 && l.households.length === 0
  const registrations = ref<Registration[]>([])

  const roleByKey = computed(() => new Map((data.value?.roles ?? []).map(r => [r.key, r])))
  const shown = computed(() => {
    const q = search.value?.trim().toLowerCase() ?? ''
    return (data.value?.logins ?? []).filter(l =>
      (!roleFilter.value || l.roles.includes(roleFilter.value))
      && (statusFilter.value === 'all'
        || (statusFilter.value === 'active' && l.active && !l.blocked)
        || (statusFilter.value === 'blocked' && (l.blocked || !l.active))
        || (statusFilter.value === 'never' && !l.last_login)
        || (statusFilter.value === 'nomember' && noMember(l)))
      && (!q || [l.name, l.email, ...l.persons.map(p => p.name)].some(t => t.toLowerCase().includes(q))))
  })

  function initials (l: Login) {
    return (l.name || l.email).split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(s => s[0]!.toUpperCase()).join('')
  }

  async function leftoverDone (l: Login) {
    busy.value = `leftover-${l.account_id}`
    try {
      await api(`/admin/logins/${l.account_id}/leftover?org=${session.org!.id}`, { method: 'DELETE' })
      notify.success('Erledigt')
      await load()
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das ging nicht.')
    } finally {
      busy.value = ''
    }
  }

  async function load () {
    loading.value = true
    try {
      const [logins, waiting] = await Promise.all([
        api<Data>(`/admin/logins?org=${session.org!.id}`),
        api<Registration[]>(`/admin/registrations?org=${session.org!.id}`),
      ])
      data.value = logins
      registrations.value = waiting
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Zugänge konnten nicht geladen werden.')
    } finally {
      loading.value = false
    }
  }

  async function toggleRole (l: Login, key: string) {
    const member = !l.roles.includes(key)
    const role = roleByKey.value.get(key)!
    if (!member && l.account_id === session.me?.account_id && !(await confirm({
      title: `Dir selbst „${role.name}“ entziehen?`,
      text: 'Danach fehlen dir eventuell die Rechte, das rückgängig zu machen.',
      action: 'Entziehen',
    }))) {
      return
    }
    busy.value = l.account_id
    try {
      await api('/admin/roles', { method: 'POST', body: JSON.stringify({ org: session.org!.id, account_id: l.account_id, role: key, member }) })
      l.roles = member ? [...l.roles, key] : l.roles.filter(r => r !== key)
      notify.success(member ? `${l.name || l.email} ist jetzt ${role.name}` : `${role.name} entzogen`)
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
    } finally {
      busy.value = ''
    }
  }

  onMounted(load)
</script>

<style scoped>
.toolbar {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr) auto;
  gap: 12px;
  align-items: center;
}

@media (max-width: 599px) {
  .toolbar {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .toolbar > :first-child {
    grid-column: 1 / -1;
  }
}

.details {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 4px 16px;
  overflow-wrap: anywhere;
}

.logins :deep(tr.dimmed > td:not(:last-child)) {
  opacity: 0.55;
}

.min-width-0 { min-width: 0; }
</style>
