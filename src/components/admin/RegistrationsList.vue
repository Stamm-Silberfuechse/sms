<template>
  <v-card variant="flat">
    <v-card-text v-if="items.length === 0" class="text-medium-emphasis">
      Niemand wartet auf eine Freischaltung.
    </v-card-text>

    <v-list v-else lines="two">
      <v-list-item
        v-for="r in items"
        :key="r.account_id"
        :subtitle="`${r.email}${r.registered_at ? ` · registriert ${formatDate(r.registered_at)}` : ''}${r.rejected ? ' · abgelehnt' : ''}`"
        :title="r.name || r.email"
      >
        <template #append>
          <v-btn
            v-if="!r.rejected"
            class="mr-1"
            :loading="busy === r.account_id"
            variant="text"
            @click="reject(r)"
          >Ablehnen</v-btn>

          <v-btn
            color="primary"
            prepend-icon="mdi-account-check-outline"
            variant="flat"
            @click="approving = r"
          >Freischalten</v-btn>
        </template>
      </v-list-item>
    </v-list>

    <FormDialog
      :model-value="!!approving"
      :on-submit="approve"
      submit-text="Freischalten"
      :title="`${approving?.name || approving?.email} freischalten`"
      @open="loadPeople"
      @update:model-value="v => { if (!v) approving = null }"
    >
      <p class="text-body-medium mb-4">
        Danach kann sich die Person anmelden. Wenn sie ein Mitglied ist, verknüpf den Zugang gleich mit ihrer Mitgliederseite.
      </p>

      <v-autocomplete
        v-model="personId"
        clearable
        hide-no-data
        item-title="name"
        item-value="id"
        :items="people"
        label="Mitglied (optional)"
      />
    </FormDialog>
  </v-card>
</template>

<script lang="ts" setup>
  import { ref, watch } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'
  import { formatDate } from '@/utils/format'

  export interface Registration { account_id: string, name: string, email: string, rejected: boolean, registered_at: string | null }

  defineProps<{ items: Registration[] }>()
  const emit = defineEmits<{ changed: [] }>()

  const session = useSessionStore()
  const notify = useNotify()
  const approving = ref<Registration | null>(null)
  const personId = ref<string | null>(null)
  const people = ref<{ id: string, name: string }[]>([])
  const busy = ref('')

  watch(approving, () => {
    personId.value = null
  })

  // members that have no login yet; the person to link is usually the one who just registered
  async function loadPeople () {
    const { data } = await supabase.from('persons').select('id, first_name, last_name').is('account_id', null).order('last_name').limit(1000)
    people.value = (data ?? []).map(p => ({ id: p.id as string, name: `${p.first_name} ${p.last_name}` }))
  }

  async function approve (): Promise<boolean> {
    try {
      await api(`/admin/registrations/${approving.value!.account_id}/approve`, {
        method: 'POST', body: JSON.stringify({ org: session.org!.id, person_id: personId.value }),
      })
      notify.success('Freigeschaltet')
      approving.value = null
      emit('changed')
      return true
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
      return false
    }
  }

  async function reject (r: Registration) {
    if (!(await confirm({ title: `${r.name || r.email} ablehnen?`, text: 'Die Registrierung wird als abgelehnt markiert; die Person sieht in der App nichts. Löschen kann die Administration in Authentik.', action: 'Ablehnen' }))) {
      return
    }
    busy.value = r.account_id
    try {
      await api(`/admin/registrations/${r.account_id}/reject`, { method: 'POST', body: JSON.stringify({ org: session.org!.id }) })
      notify.info('Abgelehnt')
      emit('changed')
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
    } finally {
      busy.value = ''
    }
  }
</script>
