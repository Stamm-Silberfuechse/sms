<template>
  <v-card title="Über diese Installation" variant="flat">
    <v-list class="pt-0" density="compact">
      <v-list-item prepend-icon="mdi-server-network-outline" title="Installation">
        <template #subtitle>
          {{ deployment.name || host }}
          <v-chip class="ml-1" :color="stage.color" size="x-small" variant="tonal">{{ stage.label }}</v-chip>
        </template>
      </v-list-item>

      <v-list-item
        prepend-icon="mdi-cellphone-link"
        :subtitle="describe(appVersion)"
        :title="`App ${versionLabel(appVersion)}`"
      />

      <v-list-item
        prepend-icon="mdi-api"
        :subtitle="server ? describe(server.server) : (failed ? 'nicht erreichbar' : 'wird geladen …')"
        :title="server ? `Server ${versionLabel(server.server)}` : 'Server'"
      />

      <v-list-item
        prepend-icon="mdi-database-outline"
        :subtitle="server?.database ? server.database.migration : ''"
        :title="server?.database ? `Datenbank: Stand ${server.database.count}` : 'Datenbank'"
      />
    </v-list>

    <v-card-actions>
      <v-spacer />
      <v-btn prepend-icon="mdi-text-box-outline" :to="{ name: 'changelog' }" variant="text">Änderungen</v-btn>

      <v-btn
        href="https://github.com/Stamm-Silberfuechse/sms"
        prepend-icon="mdi-github"
        rel="noopener"
        target="_blank"
        variant="text"
      >GitHub</v-btn>

      <v-btn prepend-icon="mdi-content-copy" variant="text" @click="copy(summary, 'Versionen kopiert')">Kopieren</v-btn>
    </v-card-actions>
  </v-card>
</template>

<script lang="ts" setup>
  // Which installation and which versions run: app (this bundle), server (sms-api), database
  // (last migration). "Kopieren" is meant for bug reports.
  import type { VersionInfo } from '@/utils/version'
  import { format } from 'date-fns'
  import { computed, onMounted, ref } from 'vue'
  import { useClipboard } from '@/composables/clipboard'
  import { useConfig } from '@/config'
  import { api } from '@/utils/api'
  import { appVersion, versionDate, versionLabel } from '@/utils/version'

  interface ServerVersions {
    server: VersionInfo
    database: { migration: string, applied_at: string, count: number } | null
  }

  const STAGES = {
    development: { label: 'Entwicklung', color: 'warning' },
    beta: { label: 'Beta', color: 'primary' },
    staging: { label: 'Test', color: 'info' },
    production: { label: 'Betrieb', color: 'success' },
  }

  const config = useConfig()
  const { copy } = useClipboard()
  const host = location.host
  const deployment = config.deployment ?? {}
  const stage = computed(() => STAGES[deployment.stage ?? 'production'])
  const server = ref<ServerVersions | null>(null)
  const failed = ref(false)

  function describe (v: VersionInfo): string {
    const day = versionDate(v.base)
    return [day ? `vom ${format(day, 'dd.MM.yyyy')}, Stand ${v.build || '?'} des Tages` : '', v.commit ? `Commit ${v.commit}` : ''].filter(Boolean).join(' · ')
  }

  const summary = computed(() => [
    `Installation: ${deployment.name || host} (${stage.value.label})`,
    `App: ${versionLabel(appVersion)}${appVersion.commit ? ` (${appVersion.commit})` : ''}`,
    `Server: ${server.value ? `${versionLabel(server.value.server)}${server.value.server.commit ? ` (${server.value.server.commit})` : ''}` : 'unbekannt'}`,
    `Datenbank: ${server.value?.database?.migration ?? 'unbekannt'}`,
  ].join('\n'))

  onMounted(async () => {
    try {
      server.value = await api<ServerVersions>('/version')
    } catch {
      failed.value = true
    }
  })
</script>
