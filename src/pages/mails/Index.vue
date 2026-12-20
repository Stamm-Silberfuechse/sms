<template>
  <v-container max-width="1400">
    <PageTitle title="Mails">
      <v-btn v-if="session.can('mails.write')" color="primary" prepend-icon="mdi-email-plus-outline" :to="{ name: 'mail-new' }">
        Neue Mail
      </v-btn>
    </PageTitle>

    <v-tabs class="mb-4" color="primary" data-test="mail-tabs" :model-value="tab">
      <v-tab
        v-for="t in TABS"
        :key="t.value"
        :data-test="`tab-${t.value}`"
        :prepend-icon="t.icon"
        :to="{ name: t.route }"
        :value="t.value"
      >
        {{ t.title }}
        <v-badge
          v-if="t.value === 'open' && pendingCount > 0"
          class="ml-2"
          color="warning"
          :content="pendingCount"
          inline
        />
      </v-tab>
    </v-tabs>

    <v-card variant="flat">
      <div class="pa-4">
        <SearchField v-model="query" data-test="mail-search" placeholder="Mails suchen" />
      </div>

      <v-data-table
        v-if="!smAndDown"
        data-test="mail-table"
        density="comfortable"
        :headers="headers"
        hover
        :items="shown"
        :items-per-page="50"
        :loading="loading"
        loading-text="Lädt …"
        :no-data-text="emptyText"
        :row-props="{ class: 'clickable' }"
        :sort-by="[{ key: 'when', order: 'desc' }]"
        @click:row="(_: unknown, { item }: { item: Row }) => router.push({ name: 'mail', params: { id: item.id } })"
      >
        <template #[`item.subject`]="{ item }">
          <router-link class="mail-link" :to="{ name: 'mail', params: { id: item.id } }">{{ item.subject || '(ohne Betreff)' }}</router-link>
        </template>

        <template #[`item.groups`]="{ item }">
          <div class="d-flex flex-wrap ga-1 py-1">
            <GroupChip v-for="g in item.groups" :key="g" :group-id="g" />
          </div>
        </template>

        <template #[`item.when`]="{ item }">
          <span class="text-no-wrap">{{ when(item) }}</span>
        </template>

        <template #[`item.status`]="{ item }">
          <v-chip :color="MAIL_STATUS[item.status].color" size="small" variant="tonal">{{ MAIL_STATUS[item.status].label }}</v-chip>
        </template>
      </v-data-table>

      <template v-else>
        <v-progress-linear v-if="loading" color="primary" indeterminate />

        <v-card-text v-if="!loading && shown.length === 0" class="text-medium-emphasis">{{ emptyText }}</v-card-text>

        <v-list v-else lines="two">
          <v-list-item
            v-for="m in shown"
            :key="m.id"
            :subtitle="subtitle(m)"
            :title="m.subject || '(ohne Betreff)'"
            :to="{ name: 'mail', params: { id: m.id } }"
          >
            <template #prepend>
              <v-icon class="mr-1" :color="MAIL_STATUS[m.status].color" :icon="m.status === 'sent' ? 'mdi-email-check-outline' : 'mdi-email-edit-outline'" />
            </template>

            <template #append>
              <v-chip :color="MAIL_STATUS[m.status].color" size="small" variant="tonal">{{ MAIL_STATUS[m.status].label }}</v-chip>
            </template>
          </v-list-item>
        </v-list>
      </template>
    </v-card>
  </v-container>
</template>

<script lang="ts" setup>
  import type { Mail } from '@/types/db'
  import { format, parseISO } from 'date-fns'
  import { de } from 'date-fns/locale'
  import { computed, onMounted, ref } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { useDisplay } from 'vuetify'
  import GroupChip from '@/components/groups/GroupChip.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import SearchField from '@/components/ui/SearchField.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { MAIL_STATUS } from '@/types/db'
  import { matchesQuery } from '@/utils/search'

  type Row = Mail & { groups: string[], when: string }
  type Tab = 'open' | 'sent' | 'archived'

  const TABS: Array<{ value: Tab, route: string, title: string, icon: string }> = [
    { value: 'open', route: 'mails', title: 'In Arbeit', icon: 'mdi-email-edit-outline' },
    { value: 'sent', route: 'mails-sent', title: 'Versendet', icon: 'mdi-email-check-outline' },
    { value: 'archived', route: 'mails-archived', title: 'Archiv', icon: 'mdi-archive-outline' },
  ]

  const session = useSessionStore()
  const notify = useNotify()
  const route = useRoute()
  const router = useRouter()
  const { smAndDown } = useDisplay()
  const mails = ref<Row[]>([])
  const loading = ref(true)
  const query = ref('')
  const tab = computed<Tab>(() => TABS.find(t => t.route === route.name)?.value ?? 'open')

  const headers = computed(() => [
    { title: 'Betreff', key: 'subject', minWidth: '280px' },
    { title: 'Gruppen', key: 'groups', sortable: false },
    { title: 'Absender', key: 'senderName' },
    { title: tab.value === 'sent' ? 'Versendet' : 'Zuletzt bearbeitet', key: 'when' },
    { title: 'Status', key: 'status' },
  ])

  const senderName = (m: Mail) => session.org?.settings.mail_senders?.find(s => s.key === m.sender)?.name ?? m.sender
  const pendingCount = computed(() => mails.value.filter(m => !m.archived && m.status === 'pending').length)
  const shown = computed(() => mails.value
    .filter(m => {
      if (tab.value === 'archived') {
        return m.archived
      }
      return !m.archived && (tab.value === 'sent' ? m.status === 'sent' : m.status !== 'sent')
    })
    .filter(m => matchesQuery(query.value, [m.subject, m.body_plain, senderName(m)]))
    .map(m => ({ ...m, senderName: senderName(m) })))
  const emptyText = computed(() => {
    if (query.value) {
      return 'Keine Mails passen zur Suche.'
    }
    return tab.value === 'open' ? 'Keine Mails in Arbeit.' : 'Hier ist nichts.'
  })

  const when = (m: Mail & { when: string }) => format(parseISO(m.when), 'd. MMM yyyy, HH:mm', { locale: de })

  function subtitle (m: Mail): string {
    const at = m.sent_at ?? m.updated_at ?? m.created_at
    return `${senderName(m)} · ${m.sent_at ? 'versendet' : 'zuletzt bearbeitet'} ${format(parseISO(at), 'd. MMMM yyyy, HH:mm', { locale: de })}`
  }

  onMounted(async () => {
    const { data, error } = await supabase.from('mails').select('*, mail_recipient_groups(group_id)').eq('organization_id', session.org!.id).order('created_at', { ascending: false })
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    // pending first: that's what approvers come for (the table sorts by date itself)
    mails.value = (data as Array<Mail & { mail_recipient_groups: Array<{ group_id: string }> }>)
      .map(({ mail_recipient_groups, ...m }) => ({ ...m, groups: mail_recipient_groups.map(g => g.group_id), when: m.sent_at ?? m.updated_at ?? m.created_at }))
      .toSorted((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1))
  })
</script>

<style scoped>
/* the subject in the table: text colour, no underline (primary on hover and focus) */
.mail-link {
  color: rgb(var(--v-theme-on-surface));
  font-weight: 500;
  text-decoration: none;
}

.mail-link:hover,
.mail-link:focus-visible {
  color: rgb(var(--v-theme-primary));
  text-decoration: underline;
}
</style>
