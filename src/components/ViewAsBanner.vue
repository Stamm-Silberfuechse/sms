<template>
  <v-banner
    v-if="current"
    color="warning"
    data-test="view-as-banner"
    density="compact"
    icon="mdi-account-switch-outline"
    lines="one"
    sticky
  >
    <v-banner-text>
      Du siehst das SMS als <strong>{{ label }}</strong>. Änderungen werden unter deinem Namen gespeichert, aber mit den Rechten dieser Rolle.
    </v-banner-text>

    <template #actions>
      <v-btn data-test="view-as-back" @click="back">Zurück zur eigenen Rolle</v-btn>
    </template>
  </v-banner>
</template>

<script lang="ts" setup>
  import { computed } from 'vue'
  import { useSessionStore } from '@/stores/session'
  import { MEMBER_VIEW, setViewAs } from '@/utils/viewAs'

  const session = useSessionStore()
  const current = computed(() => session.viewAsInfo.current)
  const label = computed(() => current.value === MEMBER_VIEW
    ? 'Mitglied / Familie'
    : session.viewAsInfo.options.find(o => o.key === current.value)?.name ?? current.value)

  function back () {
    setViewAs(null)
    window.location.assign('/')
  }
</script>
