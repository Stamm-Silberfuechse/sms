<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'admin' }" title="Benachrichtigungen">
      <v-btn color="primary" prepend-icon="mdi-plus" @click="add">Hook hinzufügen</v-btn>
    </PageTitle>

    <p class="text-medium-emphasis mb-4" style="max-width: 760px;">
      Ein Hook legt fest, wer bei einem Ereignis eine Benachrichtigung bekommt. Jede Person bekommt sie genau einmal ins
      Benachrichtigungs-Center (die Glocke), auch wenn mehrere Hooks passen. Ob sie zusätzlich als Push oder E-Mail kommt, stellt
      jede Person selbst in „Mein Konto“ ein. Wer das Ereignis selbst auslöst, bekommt nichts, und niemand erfährt etwas über Dinge,
      die die Person in der App nicht sehen darf.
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
        <template #[`item.area`]="{ item }">{{ areaLabel(catalog, item.area) }}</template>
        <template #[`item.event`]="{ item }">{{ eventLabel(catalog, item.area, item.event) }}</template>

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
            :aria-label="`${areaLabel(catalog, item.area)} ${eventLabel(catalog, item.area, item.event)} aktiv`"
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
          :items="areas"
          label="Bereich"
          @update:model-value="draft.event = currentArea?.events[0]?.event ?? ''"
        />

        <v-select
          v-model="draft.event"
          class="full"
          item-title="label"
          item-value="event"
          :items="currentArea?.events ?? []"
          label="Ereignis"
        />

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
        >
          <template #item="{ props: itemProps, item }">
            <v-list-item
              v-bind="itemProps"
              :subtitle="roleSeesAll(currentEvent, item.permissions) ? undefined : 'sieht nicht alles davon: bekommt es nur für Dinge, die sie sehen darf'"
            />
          </template>
        </v-select>

        <v-alert
          v-if="limitedRoles.length > 0"
          class="full"
          density="compact"
          type="info"
          variant="tonal"
        >
          {{ limitedRoles.join(', ') }} {{ limitedRoles.length === 1 ? 'hat' : 'haben' }} nicht das Recht, alles davon zu sehen. Mitglieder
          bekommen die Benachrichtigung nur für Dinge, die sie in der App sehen dürfen, und nicht für Gelöschtes.
        </v-alert>

        <v-text-field
          v-model="draft.note"
          class="full"
          hint="Kommt unter den Text der Benachrichtigung"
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
  // Verwaltung → Benachrichtigungen (#73, #63, org.admin): hooks say who hears about an event (the catalog public.hook_events lists all
  // events). The rows live in `hooks` (RLS: org.admin); sms-api runs them: one notification per recipient in the notification center,
  // push and mail as each recipient chose in Mein Konto. "Test auslösen" asks it to run one.
  import type { Hook, HookEvent } from '@/types/db'
  import { computed, onMounted, reactive, ref } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'
  import { areaLabel, eventLabel, groupCatalog, hasRecipient, recipientLabels, roleSeesAll, testSummary } from '@/utils/hooks'

  const session = useSessionStore()
  const notify = useNotify()

  const headers = [
    { title: 'Bereich', key: 'area' },
    { title: 'Ereignis', key: 'event' },
    { title: 'Empfänger*innen', key: 'recipients', sortable: false },
    { title: 'Aktiv', key: 'enabled', sortable: false },
    { title: '', key: 'menu', sortable: false, align: 'end' as const },
  ]

  const loading = ref(true)
  const hooks = ref<Hook[]>([])
  const roles = ref<Array<{ key: string, name: string, permissions: string[] }>>([])
  const catalog = ref<HookEvent[]>([])
  const areas = computed(() => groupCatalog(catalog.value))
  const roleNames = computed(() => Object.fromEntries(roles.value.map(r => [r.key, r.name])))

  async function load () {
    loading.value = true
    const [h, r, c] = await Promise.all([
      supabase.from('hooks').select('*').eq('organization_id', session.org!.id).order('area').order('created_at'),
      supabase.from('roles').select('key, name, permissions').eq('organization_id', session.org!.id).order('sort'),
      supabase.from('hook_events').select('*').order('sort'),
    ])
    loading.value = false
    if (h.error || r.error || c.error) {
      notify.error(describeError((h.error ?? r.error ?? c.error)!))
      return
    }
    catalog.value = c.data as HookEvent[]
    const order = new Map(catalog.value.map(e => [`${e.area}|${e.event}`, e.sort]))
    hooks.value = (h.data as Hook[]).toSorted((a, b) => (order.get(`${a.area}|${a.event}`) ?? 0) - (order.get(`${b.area}|${b.event}`) ?? 0))
    roles.value = r.data
  }

  // the dialog
  const open = ref(false)
  const submitted = ref(false)
  function blank () {
    const first = areas.value[0]
    return {
      id: '', area: first?.key ?? '', event: first?.events[0]?.event ?? '',
      to_creator: false, to_actor: false, to_roles: [] as string[], note: '',
    }
  }
  const draft = reactive(blank())
  const currentArea = computed(() => areas.value.find(a => a.key === draft.area) ?? areas.value[0])
  const currentEvent = computed(() => currentArea.value?.events.find(e => e.event === draft.event))
  // chosen roles without the event's permission: they only hear about what they may see
  const limitedRoles = computed(() => roles.value
    .filter(r => draft.to_roles.includes(r.key) && !roleSeesAll(currentEvent.value, r.permissions))
    .map(r => r.name))

  function add () {
    Object.assign(draft, blank())
    submitted.value = false
    open.value = true
  }

  function edit (h: Hook) {
    Object.assign(draft, { id: h.id, area: h.area, event: h.event, to_creator: h.to_creator, to_actor: h.to_actor, to_roles: [...h.to_roles], note: h.note })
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
      const r = await api<{ recipients: number, pushed: number, mailed: number }>(`/admin/hooks/${h.id}/test?org=${session.org!.id}`, { method: 'POST' })
      notify.success(testSummary(r))
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Der Test hat nicht geklappt.')
    }
  }

  async function remove (h: Hook) {
    if (!(await confirm({ title: 'Hook löschen', text: `${areaLabel(catalog.value, h.area)}: ${eventLabel(catalog.value, h.area, h.event)} löst dann nichts mehr aus.` }))) {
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
