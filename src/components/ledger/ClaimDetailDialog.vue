<template>
  <v-dialog v-model="open" max-width="640" scrollable>
    <v-card v-if="claim" data-test="claim-detail" rounded="lg">
      <v-card-item :subtitle="`${claim.claimant_name} · ${formatDate(claim.expense_date)}`" :title="claim.title">
        <template #append>
          <v-chip :color="CLAIM_STATUS[claim.status].color" size="small" variant="tonal">{{ CLAIM_STATUS[claim.status].title }}</v-chip>
        </template>
      </v-card-item>

      <v-card-text>
        <div class="text-headline-small mb-2">{{ formatCents(claim.amount_cents) }}</div>
        <p v-if="claim.note" class="mb-2">{{ claim.note }}</p>

        <v-alert
          v-if="claim.status === 'rejected'"
          class="mb-3"
          density="compact"
          type="error"
          variant="tonal"
        >Abgelehnt{{ claim.status_note ? `: ${claim.status_note}` : '' }}</v-alert>

        <p v-if="assignment" class="text-body-medium mb-2">Zuordnung: {{ assignment }}</p>

        <div class="text-title-small mb-1">Belege</div>

        <v-list v-if="files.length > 0" density="compact" lines="one">
          <v-list-item v-for="f in files" :key="f.id" :title="f.name">
            <template #prepend><v-icon :icon="f.mime_type === 'application/pdf' ? 'mdi-file-pdf-box' : 'mdi-file-image-outline'" /></template>

            <template #append>
              <v-btn
                aria-label="Ansehen"
                icon="mdi-eye-outline"
                size="small"
                variant="text"
                @click="view(f.id)"
              />
            </template>
          </v-list-item>
        </v-list>

        <p v-else class="text-medium-emphasis">Kein Beleg.</p>

        <template v-if="canWrite">
          <div class="text-title-small mt-3 mb-1">Bankverbindung</div>
          <div v-if="bank" data-test="claim-bank">{{ bank.holder }} · {{ bank.iban }}</div>

          <v-btn
            v-else
            data-test="show-bank"
            prepend-icon="mdi-bank-outline"
            size="small"
            variant="tonal"
            @click="showBank"
          >Anzeigen (wird protokolliert)</v-btn>
        </template>

        <template v-if="step === 'check'">
          <div class="text-title-small mt-4 mb-1">Zuordnung beim Prüfen</div>

          <v-select
            v-model="pick.category_id"
            clearable
            data-test="claim-category"
            density="compact"
            item-title="name"
            item-value="id"
            :items="categories"
            label="Kategorie"
          />

          <v-select
            v-model="pick.action_id"
            clearable
            density="compact"
            item-title="name"
            item-value="id"
            :items="actions"
            label="Aktion / Fahrt"
          />
        </template>

        <template v-if="step === 'reject'">
          <v-text-field
            v-model="pick.note"
            class="mt-4"
            data-test="reject-reason"
            density="compact"
            label="Grund"
          />
        </template>

        <template v-if="step === 'pay'">
          <div class="text-title-small mt-4 mb-1">Erstatten</div>

          <v-select
            v-model="pick.account_id"
            data-test="pay-account"
            density="compact"
            item-title="name"
            item-value="id"
            :items="accounts"
            label="Konto, von dem erstattet wird"
          />

          <v-date-input v-model="pick.date" density="compact" label="Datum der Erstattung" />
        </template>
      </v-card-text>

      <v-card-actions class="px-4 pb-4 flex-wrap ga-1">
        <v-btn
          v-if="mine && claim.status === 'submitted'"
          color="error"
          data-test="withdraw-claim"
          variant="text"
          @click="withdraw"
        >Zurückziehen</v-btn>

        <v-spacer />

        <template v-if="step">
          <v-btn variant="text" @click="step = ''">Abbrechen</v-btn>

          <v-btn
            color="primary"
            data-test="confirm-step"
            :loading="busy"
            variant="flat"
            @click="confirmStep"
          >{{ { check: 'Als geprüft markieren', reject: 'Ablehnen', pay: 'Erstatten und buchen' }[step] }}</v-btn>
        </template>

        <template v-else>
          <v-btn
            v-for="a in actionsNow"
            :key="a"
            :color="a === 'reject' ? 'error' : 'primary'"
            :data-test="`claim-${a}`"
            :variant="a === 'reject' ? 'text' : 'flat'"
            @click="start(a)"
          >{{ { check: 'Prüfen', approve: 'Genehmigen', reject: 'Ablehnen', pay: 'Erstatten' }[a] }}</v-btn>
        </template>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
  import type { LedgerAccount, LedgerClaim } from '@/types/db'
  // One claim: details, receipts, the bank details (treasury) and the next steps of the workflow.
  import { computed, reactive, ref } from 'vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError, apiView } from '@/utils/api'
  import { dateToIso, formatDate } from '@/utils/format'
  import { CLAIM_STATUS, type ClaimAction, claimActions } from '@/utils/ledgerClaims'
  import { formatCents } from '@/utils/money'

  const emit = defineEmits<{ changed: [] }>()
  const session = useSessionStore()
  const notify = useNotify()
  const open = ref(false)
  const busy = ref(false)
  const claim = ref<LedgerClaim | null>(null)
  const files = ref<Array<{ id: string, name: string, mime_type: string }>>([])
  const bank = ref<{ holder: string, iban: string } | null>(null)
  const categories = ref<Array<{ id: string, name: string }>>([])
  const actions = ref<Array<{ id: string, name: string }>>([])
  const accounts = ref<LedgerAccount[]>([])
  const step = ref<'' | 'check' | 'reject' | 'pay'>('')
  const pick = reactive({ category_id: null as string | null, action_id: null as string | null, note: '', account_id: '', date: new Date() as Date | null })
  const canWrite = computed(() => session.can('ledger.write'))
  const mine = computed(() => claim.value?.created_by === session.accountId)
  const actionsNow = computed(() => (claim.value ? claimActions(claim.value, session.accountId, p => session.can(p)) : []))
  const assignment = computed(() => [categories.value.find(c => c.id === claim.value?.category_id)?.name, actions.value.find(a => a.id === claim.value?.action_id)?.name].filter(Boolean).join(' · '))

  async function show (c: LedgerClaim) {
    claim.value = c
    bank.value = null
    step.value = ''
    files.value = []
    open.value = true
    const org = session.org!.id
    const [r, cat, act, acc] = await Promise.all([
      supabase.from('ledger_receipts').select('id, name, mime_type').or(c.entry_id ? `claim_id.eq.${c.id},entry_id.eq.${c.entry_id}` : `claim_id.eq.${c.id}`).order('created_at'),
      session.can('ledger.read') ? supabase.from('ledger_categories').select('id, name').eq('organization_id', org).order('name') : Promise.resolve({ data: [] }),
      session.can('ledger.read') ? supabase.from('ledger_actions').select('id, name').eq('organization_id', org).order('name') : Promise.resolve({ data: [] }),
      session.can('ledger.write') ? supabase.from('ledger_accounts').select('*').eq('organization_id', org).eq('active', true).order('name') : Promise.resolve({ data: [] }),
    ])
    files.value = (r.data ?? []) as Array<{ id: string, name: string, mime_type: string }>
    categories.value = (cat.data ?? []) as Array<{ id: string, name: string }>
    actions.value = (act.data ?? []) as Array<{ id: string, name: string }>
    accounts.value = (acc.data ?? []) as LedgerAccount[]
  }
  defineExpose({ show })

  async function view (id: string) {
    try {
      await apiView(`/ledger/receipts/${id}?inline=1`)
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Öffnen fehlgeschlagen.')
    }
  }

  async function showBank () {
    try {
      bank.value = await api<{ holder: string, iban: string }>(`/ledger/claims/${claim.value!.id}/bank`)
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Anzeigen fehlgeschlagen.')
    }
  }

  function start (a: ClaimAction) {
    if (a === 'approve') {
      void run('approve_ledger_claim', { claim: claim.value!.id }, 'Genehmigt')
      return
    }
    Object.assign(pick, { category_id: claim.value!.category_id, action_id: claim.value!.action_id, note: '', account_id: accounts.value[0]?.id ?? '', date: new Date() })
    step.value = a
  }

  async function confirmStep () {
    const id = claim.value!.id
    switch (step.value) {
      case 'check': {
        await run('check_ledger_claim', { claim: id, category: pick.category_id, action: pick.action_id }, 'Als geprüft markiert')

        break
      }
      case 'reject': {
        await run('reject_ledger_claim', { claim: id, note: pick.note }, 'Abgelehnt')

        break
      }
      case 'pay': {
        await run('pay_ledger_claim', { claim: id, account: pick.account_id, on_date: dateToIso(pick.date) }, 'Erstattet und gebucht')

        break
      }
    // No default
    }
  }

  async function run (fn: string, args: Record<string, unknown>, done: string) {
    busy.value = true
    const { data, error } = await supabase.rpc(fn, args)
    busy.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success(fn === 'pay_ledger_claim' && data?.status === 'pending' ? 'Erstattet; die Buchung wartet auf Freigabe' : done)
    open.value = false
    emit('changed')
  }

  async function withdraw () {
    if (!await confirm({ title: 'Auslage zurückziehen?', text: 'Sie wird samt Belegen gelöscht.', action: 'Zurückziehen' })) {
      return
    }
    await run('withdraw_ledger_claim', { claim: claim.value!.id }, 'Zurückgezogen')
  }
</script>
