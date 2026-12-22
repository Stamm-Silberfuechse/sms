<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'admin' }" title="Benachrichtigungen">
      <v-btn color="primary" prepend-icon="mdi-plus" @click="add">Hook hinzufügen</v-btn>
    </PageTitle>

    <p class="text-medium-emphasis mb-4" style="max-width: 760px;">
      Ein Hook schickt bei einem Ereignis eine Mail (über den Mailserver der Organisation) oder eine Push-Nachricht. Wer das Ereignis selbst
      auslöst, bekommt nichts. Push beachtet die Einstellungen in „Mein Konto“.
    </p>

    <v-card variant="flat">
      <v-data-table
        density="comfortable"
        :headers="headers"
        hide-default-footer
        :items="hooks"
        :items-per-page="-1"
        :loading="loading"
        no-data-text="Noch keine Hooks"
      >
        <template #[`item.area`]="{ item }">{{ areaLabel(item.area) }}</template>
        <template #[`item.event`]="{ item }">{{ eventLabel(item.area, item.event) }}</template>

        <template #[`item.action`]="{ item }">
          <v-chip
            :prepend-icon="HOOK_ACTIONS.find(a => a.key === item.action)?.icon"
            size="small"
            variant="tonal"
          >
            {{ actionLabel(item.action) }}
          </v-chip>
        </template>

        <template #[`item.recipients`]="{ item }">
          <v-chip
            v-for="label in recipientLabels(item, roleNames)"
            :key="label"
            class="mr-1"
            size="small"
            variant="outlined"
          >
            {{ label }}
          </v-chip>
        </template>

        <template #[`item.enabled`]="{ item }">
          <v-switch
            :aria-label="`${areaLabel(item.area)} ${eventLabel(item.area, item.event)} aktiv`"
            density="compact"
            hide-details
            :model-value="item.enabled"
            @update:model-value="v => toggle(item, !!v)"
          />
        </template>

        <template #[`item.menu`]="{ item }">
          <v-menu>
            <template #activator="{ props }">
              <v-btn
                v-bind="props"
                aria-label="Mehr"
                icon="mdi-dots-vertical"
                size="small"
                variant="text"
              />
            </template>

            <v-list density="compact">
              <v-list-item prepend-icon="mdi-pencil-outline" title="Bearbeiten" @click="edit(item)" />
              <v-list-item prepend-icon="mdi-send-outline" title="Test auslösen" @click="test(item)" />
              <v-list-item prepend-icon="mdi-delete-outline" title="Löschen" @click="remove(item)" />
            </v-list>
          </v-menu>
        </template>
      </v-data-table>
    </v-card>

    <FormDialog
      v-model="open"
      :on-submit="save"
      submit-text="Speichern"
      :title="draft.id ? 'Hook bearbeiten' : 'Hook hinzufügen'"
    >
      <div class="form-grid">
        <v-select
          v-model="draft.area"
          class="full"
          item-title="label"
          item-value="key"
          :items="HOOK_AREAS"
          label="Bereich"
          @update:model-value="draft.event = currentArea.events[0]!.key"
        />

        <v-select
          v-model="draft.event"
          class="full"
          item-title="label"
          item-value="key"
          :items="currentArea.events"
          label="Ereignis"
        />

        <div class="full">
          <div class="text-body-2 mb-1">Aktion</div>

          <v-radio-group v-model="draft.action" hide-details inline>
            <v-radio
              v-for="a in HOOK_ACTIONS"
              :key="a.key"
              :label="a.label"
              :value="a.key"
            />
          </v-radio-group>
        </div>

        <div class="full">
          <div class="text-body-2 mb-1">Wer bekommt sie?</div>

          <v-checkbox
            v-model="draft.to_creator"
            density="compact"
            hide-details
            label="Ersteller*in"
          />

          <v-checkbox
            v-model="draft.to_actor"
            density="compact"
            hide-details
            label="Wer es ausgelöst hat (letzte Bearbeitung)"
          />
        </div>

        <v-select
          v-model="draft.to_roles"
          chips
          class="full"
          closable-chips
          item-title="name"
          item-value="key"
          :items="roles"
          label="Mitglieder dieser Rollen"
          multiple
        />

        <v-text-field
          v-model="draft.note"
          class="full"
          hint="Kommt unter den Text der Mail"
          label="Notiz (optional)"
          persistent-hint
        />

        <v-alert
          v-if="submitted && !hasRecipient(draft)"
          class="full"
          density="compact"
          type="warning"
          variant="tonal"
        >
          Wähle aus, wer sie bekommt.
        </v-alert>
      </div>
    </FormDialog>
  </v-container>
</template>

<script lang="ts" setup>
  // Verwaltung → Benachrichtigungen (#73, org.admin): hooks send a mail or push to chosen recipients when something happens
  // (first area: Fundsachen). The rows live in `hooks` (RLS: org.admin); sms-api runs them, "Test auslösen" asks it to run one.
  import type { Hook } from '@/types/db'
  import { computed, onMounted, reactive, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'
  import { actionLabel, areaLabel, eventLabel, hasRecipient, HOOK_ACTIONS, HOOK_AREAS, recipientLabels } from '@/utils/hooks'

  const session = useSessionStore()
  const notify = useNotify()

  const headers = [
    { title: 'Bereich', key: 'area' },
    { title: 'Ereignis', key: 'event' },
    { title: 'Aktion', key: 'action' },
    { title: 'Empfänger*innen', key: 'recipients', sortable: false },
    { title: 'Aktiv', key: 'enabled', sortable: false },
    { title: '', key: 'menu', sortable: false, align: 'end' as const },
  ]

  const loading = ref(true)
  const hooks = ref<Hook[]>([])
  const roles = ref<Array<{ key: string, name: string }>>([])
  const roleNames = computed(() => Object.fromEntries(roles.value.map(r => [r.key, r.name])))

  async function load () {
    loading.value = true
    const [h, r] = await Promise.all([
      supabase.from('hooks').select('*').eq('organization_id', session.org!.id).order('area').order('created_at'),
      supabase.from('roles').select('key, name').eq('organization_id', session.org!.id).order('sort'),
    ])
    loading.value = false
    if (h.error || r.error) {
      notify.error(describeError((h.error ?? r.error)!))
      return
    }
    hooks.value = h.data as Hook[]
    roles.value = r.data
  }

  // the dialog
  const open = ref(false)
  const submitted = ref(false)
  function blank () {
    return {
      id: '', area: HOOK_AREAS[0]!.key, event: HOOK_AREAS[0]!.events[0]!.key, action: 'push' as Hook['action'],
      to_creator: false, to_actor: false, to_roles: [] as string[], note: '',
    }
  }
  const draft = reactive(blank())
  const currentArea = computed(() => HOOK_AREAS.find(a => a.key === draft.area) ?? HOOK_AREAS[0]!)

  function add () {
    Object.assign(draft, blank())
    submitted.value = false
    open.value = true
  }

  function edit (h: Hook) {
    Object.assign(draft, { id: h.id, area: h.area, event: h.event, action: h.action, to_creator: h.to_creator, to_actor: h.to_actor, to_roles: [...h.to_roles], note: h.note })
    submitted.value = false
    open.value = true
  }

  async function save (): Promise<boolean> {
    submitted.value = true
    if (!hasRecipient(draft)) {
      return false
    }
    const { id, ...values } = draft
    const { error } = id
      ? await supabase.from('hooks').update(values).eq('id', id)
      : await supabase.from('hooks').insert({ ...values, organization_id: session.org!.id })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    await load()
    return true
  }

  async function toggle (h: Hook, enabled: boolean) {
    const { error } = await supabase.from('hooks').update({ enabled }).eq('id', h.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    h.enabled = enabled
  }

  async function test (h: Hook) {
    try {
      const r = await api<{ recipients: number, sent: number }>(`/admin/hooks/${h.id}/test?org=${session.org!.id}`, { method: 'POST' })
      notify.success(`Test: ${r.sent} ${h.action === 'mail' ? 'Mails' : 'Pushes'} an ${r.recipients} ${r.recipients === 1 ? 'Person' : 'Personen'} verschickt.`)
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Der Test hat nicht geklappt.')
    }
  }

  async function remove (h: Hook) {
    if (!(await confirm({ title: 'Hook löschen', text: `${areaLabel(h.area)}: ${eventLabel(h.area, h.event)} (${actionLabel(h.action)}) löst dann nichts mehr aus.` }))) {
      return
    }
    const { error } = await supabase.from('hooks').delete().eq('id', h.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    await load()
  }

  onMounted(load)
</script>
