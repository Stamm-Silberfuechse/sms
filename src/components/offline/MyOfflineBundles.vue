<template>
  <v-card v-if="rows.length > 0" data-test="my-offline-bundles" variant="flat">
    <v-card-item prepend-icon="mdi-briefcase-lock-outline" title="Fahrtenmappen auf deinen Geräten">
      <v-card-subtitle class="text-wrap">
        Ist ein Gerät verloren gegangen, sperre sie hier: Das Gerät löscht sie, sobald es online ist. Ohne Passkey lässt sie sich ohnehin
        nicht öffnen.
      </v-card-subtitle>
    </v-card-item>

    <v-list lines="two">
      <v-list-item
        v-for="r in rows"
        :key="r.id"
        :class="{ 'text-disabled': r.revoked_at }"
        :data-test="`my-offline-${r.id}`"
        prepend-icon="mdi-cellphone-lock"
        :subtitle="describe(r)"
        :title="`${r.event?.title ?? 'Termin'} · ${r.device || 'Gerät'}`"
      >
        <template #append>
          <v-btn
            v-if="!r.revoked_at"
            data-test="my-offline-revoke"
            text="Sperren"
            variant="text"
            @click="revoke(r)"
          />
        </template>
      </v-list-item>
    </v-list>

    <v-card-actions>
      <v-btn prepend-icon="mdi-briefcase-outline" :to="{ name: 'offline' }" variant="text">Fahrtenmappen auf diesem Gerät</v-btn>
    </v-card-actions>
  </v-card>
</template>

<script lang="ts" setup>
  // Mein Konto (#284): the Fahrtenmappen this login downloaded and that are still valid, per device; each can be revoked.
  import { onMounted, ref } from 'vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOfflineStore } from '@/stores/offline'
  import { useSessionStore } from '@/stores/session'
  import { formatDateTime } from '@/utils/format'

  interface Row { id: string, device: string, persons: number, created_at: string, valid_until: string, revoked_at: string | null, event: { title: string } | null }

  const session = useSessionStore()
  const offline = useOfflineStore()
  const notify = useNotify()
  const rows = ref<Row[]>([])

  function describe (r: Row) {
    return [
      `${r.persons} Personen`,
      `gespeichert ${formatDateTime(r.created_at)}`,
      r.revoked_at ? `gesperrt ${formatDateTime(r.revoked_at)}` : `gültig bis ${formatDateTime(r.valid_until)}`,
    ].join(' · ')
  }

  async function load () {
    const { data } = await supabase.from('offline_bundles')
      .select('id, device, persons, created_at, valid_until, revoked_at, event:events(title)')
      .eq('account_id', session.accountId)
      .gt('valid_until', new Date().toISOString())
      .order('created_at', { ascending: false })
    rows.value = (data ?? []) as unknown as Row[]
  }

  async function revoke (r: Row) {
    if (!(await confirm({ title: 'Fahrtenmappe sperren?', text: `${r.event?.title ?? 'Termin'} auf ${r.device || 'diesem Gerät'}: Das Gerät löscht sie, sobald es wieder online ist.`, action: 'Sperren' }))) {
      return
    }
    const { error } = await supabase.from('offline_bundles').update({ revoked_at: new Date().toISOString() }).eq('id', r.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    // on this device right away
    if (offline.records.some(x => x.id === r.id)) {
      await offline.remove(r.id, { revoke: false })
    }
    notify.success('Fahrtenmappe gesperrt')
    await load()
  }

  onMounted(load)
</script>
