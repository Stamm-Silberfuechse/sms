<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'mails' }" :title="isNew ? 'Neue Mail' : (draft.subject || 'Mail')">
      <v-chip v-if="mail" :color="MAIL_STATUS[mail.status].color" variant="tonal">{{ MAIL_STATUS[mail.status].label }}</v-chip>
    </PageTitle>

    <div v-if="loading" class="d-flex justify-center pt-8">
      <v-progress-linear
        color="primary"
        height="6"
        indeterminate
        rounded
        style="max-width: 200px;"
      />
    </div>

    <v-row v-else>
      <v-col cols="12" lg="8">
        <v-alert v-if="mail?.status === 'rejected'" class="mb-4" type="warning" variant="tonal">
          Diese Mail wurde abgelehnt. Überarbeite sie und reiche sie erneut ein.
        </v-alert>

        <v-alert v-if="mail?.error" class="mb-4" :type="mail.status === 'sent' ? 'info' : 'error'" variant="tonal">{{ mail.error }}</v-alert>

        <v-card variant="flat">
          <!-- sent (or on its way): the facts as text, the mail itself below -->
          <v-table v-if="!editable && mail" class="facts">
            <tbody>
              <tr>
                <th>Absendeadresse</th>
                <td>{{ senderLabel }}</td>
              </tr>

              <tr>
                <th>Betreff</th>
                <td class="font-weight-medium">{{ mail.subject }}</td>
              </tr>

              <tr>
                <th>An</th>
                <td>{{ senderAddress || '–' }} <span class="text-medium-emphasis">(alle Adressen in Bcc)</span></td>
              </tr>

              <tr>
                <th>Gruppen</th>

                <td>
                  <div v-if="draft.groups.length > 0" class="d-flex flex-wrap ga-1 py-1">
                    <GroupChip v-for="g in draft.groups" :key="g" :group-id="g" />
                  </div>

                  <span v-else class="text-medium-emphasis">keine</span>
                </td>
              </tr>

              <tr>
                <th>Eltern</th>

                <td>
                  <v-icon :color="mail.include_guardians ? 'success' : undefined" :icon="mail.include_guardians ? 'mdi-check' : 'mdi-close'" size="small" />
                  {{ mail.include_guardians ? 'ja, auch an die Eltern' : 'nein' }}
                </td>
              </tr>

              <tr v-if="mail.extra_recipients.length > 0">
                <th>Weitere Adressen</th>
                <td>{{ mail.extra_recipients.join(', ') }}</td>
              </tr>

              <tr v-if="mail.template_id">
                <th>Vorlage</th>
                <td>{{ templates.find(t => t.id === mail!.template_id)?.name ?? '–' }}</td>
              </tr>

              <tr v-if="draft.attachments.length > 0">
                <th>Anhänge</th>

                <td>
                  <div v-for="a in draft.attachments" :key="a.path" class="py-1">
                    <a class="text-primary" href="#" @click.prevent="download(a)"><v-icon icon="mdi-paperclip" size="16" /> {{ a.name }}</a>
                    <span class="text-medium-emphasis text-body-small ml-1">{{ formatSize(a.size) }}</span>
                  </div>
                </td>
              </tr>

              <tr>
                <th>Geschrieben</th>
                <td>{{ people.get(mail.created_by ?? '') ?? '–' }}<span v-if="mail.created_at">, {{ when(mail.created_at) }}</span></td>
              </tr>

              <tr v-if="mail.approved_at">
                <th>Freigegeben</th>
                <td>{{ people.get(mail.approved_by ?? '') ?? '–' }}, {{ when(mail.approved_at) }}</td>
              </tr>

              <tr v-if="mail.sent_at">
                <th>Versendet</th>
                <td>{{ when(mail.sent_at) }}<span v-if="preview"> an {{ preview.count }} {{ preview.count === 1 ? 'Adresse' : 'Adressen' }}</span></td>
              </tr>
            </tbody>
          </v-table>

          <v-form v-else ref="form" @submit.prevent>
            <v-card-text>
              <v-row density="compact">
                <v-col cols="12" sm="5">
                  <v-select
                    v-model="draft.sender"
                    item-title="name"
                    item-value="key"
                    :items="senders"
                    label="Absendeadresse"
                    :rules="[(v: string) => !!v || 'Bitte wählen']"
                  >
                    <template #item="{ props, item }">
                      <v-list-item v-bind="props" :subtitle="item.address" />
                    </template>
                  </v-select>
                </v-col>

                <v-col cols="12" sm="7">
                  <v-text-field v-model="draft.subject" label="Betreff" :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']" />
                </v-col>

                <v-col v-if="templates.length > 0" cols="12" sm="5">
                  <v-select
                    v-model="draft.template_id"
                    item-title="name"
                    item-value="id"
                    :items="templateItems"
                    label="Vorlage"
                    prepend-inner-icon="mdi-palette-outline"
                  />
                </v-col>

                <v-col cols="12">
                  <GroupSelect v-model="draft.groups" :closable-chips="editable" label="An Gruppen (mit Untergruppen)" />
                </v-col>

                <v-col cols="12" sm="5">
                  <v-switch v-model="draft.include_guardians" hide-details label="Auch an die Eltern" />
                </v-col>

                <v-col cols="12" sm="7">
                  <v-combobox
                    v-model="draft.extra_recipients"
                    chips
                    :closable-chips="editable"
                    density="compact"
                    hide-no-data
                    label="Weitere Adressen (E-Mail)"
                    multiple
                    :rules="[validEmails]"
                    variant="outlined"
                  />
                </v-col>

                <v-col cols="12">
                  <RichTextEditor v-model="draft.body_html" v-model:text="draft.body_plain" :readonly="!editable" />
                </v-col>

                <v-col cols="12">
                  <div class="text-title-small text-medium-emphasis mb-2">Anhänge</div>

                  <v-list v-if="draft.attachments.length > 0" density="compact">
                    <v-list-item
                      v-for="a in draft.attachments"
                      :key="a.path"
                      prepend-icon="mdi-paperclip"
                      :subtitle="formatSize(a.size)"
                      :title="a.name"
                    >
                      <template v-if="editable" #append>
                        <v-btn
                          aria-label="Anhang entfernen"
                          icon="mdi-close"
                          size="small"
                          variant="text"
                          @click="removeAttachment(a.path)"
                        />
                      </template>
                    </v-list-item>
                  </v-list>

                  <v-file-upload
                    v-if="editable"
                    v-model="newFiles"
                    clearable
                    multiple
                    show-size
                    title="Dateien hierher ziehen"
                  />
                </v-col>
              </v-row>
            </v-card-text>
          </v-form>

          <v-divider />

          <v-card-actions class="flex-wrap ga-2 pa-4">
            <template v-if="mail && canDelete">
              <v-btn prepend-icon="mdi-delete-outline" variant="text" @click="remove">Löschen</v-btn>
            </template>

            <v-btn
              v-if="mail && ['sent', 'rejected', 'draft'].includes(mail.status)"
              :prepend-icon="mail.archived ? 'mdi-archive-arrow-up-outline' : 'mdi-archive-outline'"
              variant="text"
              @click="setArchived(!mail.archived)"
            >
              {{ mail.archived ? 'Aus dem Archiv' : 'Archivieren' }}
            </v-btn>

            <v-spacer />

            <v-btn
              v-if="mail && editable"
              :loading="busy === 'preview'"
              prepend-icon="mdi-eye-outline"
              variant="text"
              @click="showPreview()"
            >Vorschau</v-btn>

            <template v-if="editable && session.can('mails.write')">
              <v-btn :loading="busy === 'save'" variant="text" @click="save()">Speichern</v-btn>

              <v-btn
                v-if="!mail || ['draft', 'rejected'].includes(mail.status)"
                color="primary"
                :loading="busy === 'submit'"
                prepend-icon="mdi-send-clock-outline"
                :variant="canApprove ? 'text' : 'flat'"
                @click="submit"
              >
                Zur Freigabe einreichen
              </v-btn>
            </template>

            <template v-if="mail && canApprove && ['pending', 'approved', 'failed'].includes(mail.status)">
              <v-btn v-if="mail.status === 'pending'" :loading="busy === 'reject'" variant="text" @click="reject">Ablehnen</v-btn>

              <v-btn
                color="primary"
                :loading="busy === 'send'"
                prepend-icon="mdi-send-outline"
                variant="flat"
                @click="send"
              >
                {{ mail.status === 'failed' ? 'Erneut versenden' : 'Freigeben und versenden' }}
              </v-btn>
            </template>
          </v-card-actions>
        </v-card>

        <v-card v-if="!editable && (mail?.sent_html || previewHtml)" class="mt-4" variant="flat">
          <v-card-item :subtitle="mail?.sent_html ? 'genau so, wie sie verschickt wurde' : 'Vorschau'" title="Die Mail">
            <template #append>
              <MailSchemeToggle v-model="scheme" />
            </template>
          </v-card-item>

          <iframe
            class="w-100 mail-frame"
            sandbox=""
            :srcdoc="withScheme(mail?.sent_html || previewHtml, scheme)"
            title="Mail"
          />
        </v-card>

        <FormDialog v-model="previewOpen" :max-width="760" readonly title="Vorschau">
          <div class="d-flex justify-end mb-2">
            <MailSchemeToggle v-model="scheme" />
          </div>

          <iframe
            class="w-100"
            sandbox=""
            :srcdoc="withScheme(previewHtml, scheme)"
            style="height: 70vh; border: 0;"
            title="Vorschau"
          />
        </FormDialog>
      </v-col>

      <v-col cols="12" lg="4">
        <v-card title="Empfänger*innen" variant="flat">
          <v-card-text v-if="!preview" class="text-medium-emphasis">
            Speichere die Mail, um zu sehen, wer sie bekommt.
          </v-card-text>

          <template v-else>
            <v-card-text>
              <div class="text-display-medium font-Quicksand text-primary">{{ preview.count }}</div>
              <div class="text-medium-emphasis mb-2">{{ preview.count === 1 ? 'Adresse' : 'Adressen' }}, alle in Bcc</div>

              <div class="d-flex flex-wrap ga-2">
                <v-chip v-for="(n, via) in preview.by" :key="via" size="small" variant="tonal">{{ VIA[via] ?? via }}: {{ n }}</v-chip>
              </div>
            </v-card-text>

            <v-expansion-panels v-if="preview.count > 0" flat>
              <v-expansion-panel title="Adressen anzeigen">
                <v-expansion-panel-text>
                  <div v-for="e in preview.emails" :key="e" class="text-body-medium">{{ e }}</div>
                </v-expansion-panel-text>
              </v-expansion-panel>
            </v-expansion-panels>
          </template>
        </v-card>

      </v-col>
    </v-row>
  </v-container>
</template>

<script lang="ts" setup>
  import type { Attachment, Mail, MailTemplate } from '@/types/db'
  import { format, parseISO } from 'date-fns'
  import { de } from 'date-fns/locale'
  import { computed, onMounted, ref } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import FormDialog from '@/components/FormDialog.vue'
  import GroupChip from '@/components/groups/GroupChip.vue'
  import GroupSelect from '@/components/groups/GroupSelect.vue'
  import MailSchemeToggle from '@/components/MailSchemeToggle.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import RichTextEditor from '@/components/RichTextEditor.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { MAIL_STATUS } from '@/types/db'
  import { api, ApiError } from '@/utils/api'
  import { type MailScheme, withScheme } from '@/utils/mailScheme'
  import { formatSize, safeFileName, signedUrls } from '@/utils/storage'

  interface Preview { count: number, by: Record<string, number>, emails: string[] }
  const VIA: Record<string, string> = { self: 'Mitglieder', guardian: 'Eltern', household: 'Haushalte', extra: 'Weitere' }
  const EMAIL = /^[^@\s]+@[^\s@][^\s.@]*\.[^\s@]+$/

  const route = useRoute()
  const router = useRouter()
  const session = useSessionStore()
  const notify = useNotify()

  const isNew = computed(() => route.name === 'mail-new')
  const mail = ref<Mail | null>(null)
  const loading = ref(!isNew.value)
  const busy = ref<'' | 'save' | 'submit' | 'send' | 'reject' | 'preview'>('')
  const previewOpen = ref(false)
  const previewHtml = ref('')
  const scheme = ref<MailScheme>('light')
  const form = ref<{ validate: () => Promise<{ valid: boolean }> }>()
  const newFiles = ref<File[]>([])
  const preview = ref<Preview | null>(null)
  const senders = computed(() => session.org?.settings.mail_senders ?? [])

  const draft = ref({
    sender: senders.value[0]?.key ?? '',
    subject: '',
    groups: [] as string[],
    include_guardians: true,
    extra_recipients: [] as string[],
    body_html: '',
    body_plain: '',
    attachments: [] as Attachment[],
    template_id: null as string | null,
  })
  const removedFiles: string[] = []

  // MJML templates; "null" is the organization's default
  const templates = ref<Pick<MailTemplate, 'id' | 'name' | 'is_default'>[]>([])
  const templateItems = computed(() => {
    const standard = templates.value.find(t => t.is_default)
    return [
      { id: null, name: standard ? `Standard (${standard.name})` : 'Standard' },
      ...templates.value.filter(t => !t.is_default),
    ]
  })

  const canApprove = computed(() => session.can('mails.approve'))
  const editable = computed(() => !mail.value || ['draft', 'rejected', 'pending', 'failed'].includes(mail.value.status))
  const canDelete = computed(() => session.can('mails.write') && !!mail.value && ['draft', 'pending', 'rejected'].includes(mail.value.status))

  const people = ref(new Map<string, string>())
  const senderOf = computed(() => senders.value.find(x => x.key === mail.value?.sender))
  const senderAddress = computed(() => senderOf.value?.address ?? '')
  const senderLabel = computed(() => senderOf.value ? `${senderOf.value.name} <${senderOf.value.address}>` : (mail.value?.sender ?? '–'))
  const when = (iso: string) => format(parseISO(iso), 'd. MMMM yyyy \'um\' HH:mm', { locale: de })

  async function download (a: Attachment) {
    const url = (await signedUrls('mail-attachments', [a.path]))[a.path]
    if (url) {
      window.open(url, '_blank', 'noopener')
    }
  }

  const validEmails = (list: string[]) => list.every(e => EMAIL.test(e.trim())) || 'Bitte nur E-Mail-Adressen eintragen'

  async function load (id: string) {
    const { data, error } = await supabase.from('mails').select('*, mail_recipient_groups(group_id)').eq('id', id).maybeSingle()
    loading.value = false
    if (error || !data) {
      notify.error(error ? describeError(error) : 'Diese Mail gibt es nicht.')
      return
    }
    const { mail_recipient_groups, ...m } = data as Mail & { mail_recipient_groups: { group_id: string }[] }
    mail.value = m
    draft.value = {
      sender: m.sender, subject: m.subject, groups: mail_recipient_groups.map(g => g.group_id),
      include_guardians: m.include_guardians, extra_recipients: [...m.extra_recipients], body_plain: m.body_plain,
      // older mails have only plain text: show it as paragraphs in the editor
      body_html: m.body_html && !m.body_html.startsWith('<!doctype')
        ? m.body_html
        : m.body_plain.split(/\n{2,}/).map(p => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join(''),
      attachments: [...(m.attachments ?? [])],
      template_id: m.template_id,
    }
    await loadPreview()
    const ids = [m.created_by, m.approved_by].filter((x): x is string => !!x)
    if (ids.length > 0) {
      const { data: names } = await supabase.rpc('account_names', { ids })
      people.value = new Map(((names ?? []) as Array<{ id: string, name: string }>).map(n => [n.id, n.name]))
    }
    // not sent yet but no longer editable (approved, on its way): show the preview below
    if (!editable.value && !m.sent_html) {
      await showPreview(false)
    }
  }

  async function loadPreview () {
    const { data } = await supabase.rpc('mail_recipients', { mail: mail.value!.id })
    preview.value = data as Preview
  }

  function removeAttachment (path: string) {
    draft.value.attachments = draft.value.attachments.filter(a => a.path !== path)
    removedFiles.push(path)
  }

  /** saves content, groups and files; returns false when something failed (already reported) */
  async function save (status?: Mail['status'], quiet = false): Promise<boolean> {
    if (!(await form.value!.validate()).valid) {
      return false
    }
    busy.value = busy.value || 'save'
    try {
      const orgId = session.org!.id
      const d = draft.value
      const row = {
        sender: d.sender, subject: d.subject.trim(), include_guardians: d.include_guardians,
        extra_recipients: d.extra_recipients.map(e => e.trim()), body_plain: d.body_plain ?? '', body_html: d.body_html ?? '',
        template_id: d.template_id,
      }
      const res = mail.value
        ? await supabase.from('mails').update(row).eq('id', mail.value.id).select('id').single()
        : await supabase.from('mails').insert({ ...row, organization_id: orgId, status: 'draft' }).select('id').single()
      if (res.error) {
        throw res.error
      }
      const id = res.data.id as string

      const uploaded: Attachment[] = []
      for (const file of newFiles.value) {
        const path = `${orgId}/${id}/${crypto.randomUUID().slice(0, 8)}-${safeFileName(file.name)}`
        const up = await supabase.storage.from('mail-attachments').upload(path, file, { contentType: file.type || undefined })
        if (up.error) {
          throw up.error
        }
        uploaded.push({ path, name: file.name, size: file.size, mime_type: file.type })
      }
      const attachments = [...d.attachments, ...uploaded]
      const upd = await supabase.from('mails').update({ attachments, ...(status ? { status } : {}) }).eq('id', id)
      if (upd.error) {
        throw upd.error
      }
      if (removedFiles.length > 0) {
        await supabase.storage.from('mail-attachments').remove(removedFiles.splice(0))
      }
      const del = await supabase.from('mail_recipient_groups').delete().eq('mail_id', id)
      if (del.error) {
        throw del.error
      }
      if (d.groups.length > 0) {
        const ins = await supabase.from('mail_recipient_groups')
          .insert(d.groups.map(group_id => ({ organization_id: orgId, mail_id: id, group_id })))
        if (ins.error) {
          throw ins.error
        }
      }
      newFiles.value = []
      if (!quiet) {
        notify.success('Gespeichert')
      }
      if (isNew.value) {
        await router.replace({ name: 'mail', params: { id } })
      }
      await load(id)
      return true
    } catch (error) {
      notify.error(describeError(error as { code?: string, message?: string }))
      return false
    } finally {
      busy.value = ''
    }
  }

  function escapeHtml (s: string) {
    return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
  }

  /** open: show it in the dialog (otherwise only loaded, for the card of a mail that can't be edited any more) */
  async function showPreview (open = true) {
    busy.value = 'preview'
    // unsaved changes count: save first (quietly), unless the mail is already out
    if (editable.value && !(await save(undefined, true))) {
      busy.value = ''
      return
    }
    try {
      previewHtml.value = (await api<{ html: string }>(`/mails/${mail.value!.id}/preview`)).html
      previewOpen.value = open
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Vorschau nicht möglich')
    } finally {
      busy.value = ''
    }
  }

  async function submit () {
    busy.value = 'submit'
    if (await save('pending', true)) {
      notify.success('Zur Freigabe eingereicht')
    }
  }

  async function reject () {
    busy.value = 'reject'
    const { error } = await supabase.from('mails').update({ status: 'rejected' }).eq('id', mail.value!.id)
    busy.value = ''
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.info('Abgelehnt')
    await load(mail.value!.id)
  }

  async function send () {
    busy.value = 'send'
    if (!(await save(undefined, true))) {
      return
    }
    const n = preview.value?.count ?? 0
    // in test mode nothing leaves the server: say so before, not only after (#110)
    const dryRun = await api<{ dry_run: boolean }>(`/mails/${mail.value!.id}/preview`).then(r => r.dry_run).catch(() => false)
    const text = dryRun
      ? 'Testmodus: Es wird nichts wirklich verschickt, die Mail wird nur als versendet markiert (Verwaltung → Organisation → Mail).'
      : 'Alle Adressen stehen in Bcc. Versendet ist versendet.'
    if (!(await confirm({ title: `An ${n} ${n === 1 ? 'Adresse' : 'Adressen'} versenden?`, text, action: 'Versenden' }))) {
      return
    }
    busy.value = 'send'
    try {
      const res = await api<{ recipients: number, dryRun: boolean }>(`/mails/${mail.value!.id}/send`, { method: 'POST' })
      notify.success(res.dryRun ? `Testmodus: an ${res.recipients} Adressen „versendet“ (nichts verschickt)` : `An ${res.recipients} Adressen versendet`)
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Versand fehlgeschlagen')
    } finally {
      busy.value = ''
      await load(mail.value!.id)
    }
  }

  async function setArchived (archived: boolean) {
    const { error } = await supabase.from('mails').update({ archived }).eq('id', mail.value!.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success(archived ? 'Archiviert' : 'Aus dem Archiv geholt')
    await load(mail.value!.id)
  }

  async function remove () {
    if (!(await confirm({ title: `Mail „${mail.value!.subject || 'ohne Betreff'}“ löschen` }))) {
      return
    }
    const { error } = await supabase.from('mails').delete().eq('id', mail.value!.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    const paths = (mail.value!.attachments ?? []).map(a => a.path)
    if (paths.length > 0) {
      await supabase.storage.from('mail-attachments').remove(paths)
    }
    notify.success('Mail gelöscht')
    router.push({ name: 'mails' })
  }

  onMounted(async () => {
    if (!isNew.value) {
      load(route.params.id as string)
    }
    const { data } = await supabase.from('mail_templates').select('id, name, is_default').eq('organization_id', session.org!.id).order('name')
    templates.value = data ?? []
  })
</script>

<style scoped>
.facts th {
  width: 170px;
  white-space: nowrap;
  vertical-align: top;
  padding-top: 12px !important;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  font-weight: 500;
}

.facts td {
  vertical-align: top;
  padding-top: 10px !important;
  padding-bottom: 10px !important;
}

.mail-frame {
  height: 70vh;
  min-height: 480px;
  border: 0;
  display: block;
}
</style>
