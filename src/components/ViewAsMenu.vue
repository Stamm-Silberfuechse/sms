<template>
  <v-menu v-if="session.viewAsInfo.allowed" location="top end">
    <template #activator="{ props: activator }">
      <v-btn
        v-bind="activator"
        aria-label="Rollentausch"
        color="primary"
        data-no-tooltip
        data-test="view-as"
        icon="mdi-account-switch-outline"
        variant="text"
      />
    </template>

    <v-list density="compact">
      <v-list-subheader>Ansicht als</v-list-subheader>

      <v-list-item
        :active="!session.viewAsInfo.current"
        color="primary"
        title="Eigene Rolle"
        @click="choose(null)"
      />

      <v-list-item
        :active="session.viewAsInfo.current === MEMBER_VIEW"
        color="primary"
        data-test="view-as-member"
        subtitle="ohne Rolle, nur die eigene Familie"
        title="Mitglied / Familie"
        @click="choose(MEMBER_VIEW)"
      />

      <v-list-item
        v-for="o in session.viewAsInfo.options"
        :key="o.key"
        :active="session.viewAsInfo.current === o.key"
        color="primary"
        :data-test="`view-as-${o.key}`"
        :title="o.name"
        @click="choose(o.key)"
      />
    </v-list>
  </v-menu>
</template>

<script lang="ts" setup>
  // Rollentausch (#191): an administrator looks at the app as another role. The page reloads so that everything is read anew.
  import { supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { MEMBER_VIEW, setViewAs } from '@/utils/viewAs'

  const session = useSessionStore()

  async function choose (key: string | null) {
    // the start of a swap is noted in the log (#230); the swap goes ahead even if that fails
    if (key && session.org) {
      await supabase.rpc('log_view_as', { org: session.org.id, as_role: key }).then(undefined, () => undefined)
    }
    setViewAs(key)
    window.location.assign('/')
  }
</script>
