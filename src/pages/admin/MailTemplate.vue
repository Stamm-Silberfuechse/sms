<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'admin-mail-templates' }" :title="isNew ? 'Neue Mailvorlage' : (draft.name || 'Mailvorlage')">
      <v-btn v-if="!isNew" prepend-icon="mdi-delete-outline" variant="text" @click="remove">Löschen</v-btn>

      <v-btn
        color="primary"
        :disabled="loading"
        :loading="saving"
        prepend-icon="mdi-content-save-outline"
        variant="flat"
        @click="save"
      >
        Speichern
      </v-btn>
    </PageTitle>

    <v-row>
      <v-col cols="12" lg="6">
        <v-card variant="flat">
          <v-form ref="form" @submit.prevent="save">
            <v-card-text class="d-flex flex-column ga-4">
              <div class="form-grid">
                <v-text-field v-model="draft.name" :autofocus="autofocus && isNew" label="Name" :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']" />

                <v-switch
                  v-model="draft.is_default"
                  class="align-self-center"
                  color="primary"
                  hide-details
                  label="Standardvorlage"
                />

                <v-text-field v-model="draft.description" class="full" label="Beschreibung (optional)" />
              </div>

              <div>
                <div class="form-section-title mb-2">Platzhalter (klicken zum Einfügen)</div>

                <div class="d-flex flex-wrap ga-1">
                  <v-chip
                    v-for="p in placeholders"
                    :key="p.key"
                    :color="p.key === 'inhalt' ? 'primary' : undefined"
                    size="small"
                    :title="p.label"
                    variant="tonal"
                    @click="editor?.insert(placeholder(p.key))"
                  >
                    {{ placeholder(p.key) }}
                  </v-chip>
                </div>
              </div>

              <CodeEditor ref="editor" v-model="draft.mjml" min-height="480px" />

              <v-alert v-if="!loading && !hasContent" density="compact" type="warning" variant="tonal">
                Ohne <code v-pre>{{inhalt}}</code> fehlt in den Mails der eigentliche Text.
              </v-alert>

              <v-alert v-if="errors.length > 0" density="compact" type="error" variant="tonal">
                <div v-for="(e, i) in errors" :key="i">
                  <a v-if="e.line" class="text-error font-weight-medium" href="#" @click.prevent="editor?.goToLine(e.line)">Zeile {{ e.line }}:</a>
                  {{ e.message }}
                </div>
              </v-alert>
            </v-card-text>
          </v-form>
        </v-card>
      </v-col>

      <v-col cols="12" lg="6">
        <v-card class="preview-card" variant="flat">
          <div class="d-flex align-center ga-2 px-4 pt-3">
            <span class="text-title-medium">Vorschau</span>

            <v-progress-circular
              v-if="rendering"
              color="primary"
              indeterminate
              size="16"
              width="2"
            />

            <v-spacer />

            <MailSchemeToggle v-model="scheme" class="mr-2" />

            <v-btn-toggle
              v-model="width"
              color="primary"
              density="compact"
              divided
              mandatory
              variant="outlined"
            >
              <v-btn aria-label="Breit" icon="mdi-monitor" :value="760" />
              <v-btn aria-label="Handy" icon="mdi-cellphone" :value="375" />
            </v-btn-toggle>
          </div>

          <v-card-text>
            <div class="preview-frame">
              <iframe sandbox="" :srcdoc="withScheme(html, scheme)" :style="{ width: `${width}px` }" title="Vorschau" />
            </div>

            <div class="text-body-small text-medium-emphasis mt-2">Mit einem Beispieltext. Die Vorschau zeigt den aktuellen Stand, auch ungespeichert.</div>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>
  </v-container>
</template>

<script lang="ts" setup>
  import type { MailTemplate } from '@/types/db'
  import { computed, onMounted, ref, watch } from 'vue'
  import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
  import CodeEditor from '@/components/CodeEditor.vue'
  import MailSchemeToggle from '@/components/MailSchemeToggle.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'
  import { autofocus } from '@/utils/device'
  import { type MailScheme, withScheme } from '@/utils/mailScheme'

  interface RenderError { line: number | null, message: string }

  const route = useRoute()
  const router = useRouter()
  const session = useSessionStore()
  const notify = useNotify()

  const isNew = computed(() => route.params.id === 'neu')
  const loading = ref(true)
  const saving = ref(false)
  const form = ref<{ validate: () => Promise<{ valid: boolean }> }>()
  const editor = ref<InstanceType<typeof CodeEditor>>()
  const draft = ref({ name: '', description: '', mjml: '', is_default: false })
  const saved = ref('')
  const placeholders = ref<{ key: string, label: string }[]>([])
  const html = ref('')
  const errors = ref<RenderError[]>([])
  const rendering = ref(false)
  const width = ref(760)
  const scheme = ref<MailScheme>('light')
  const placeholder = (key: string) => `{{${key}}}`
  const hasContent = computed(() => /\{\{\s*inhalt\s*\}\}/i.test(draft.value.mjml))
  const dirty = computed(() => !loading.value && JSON.stringify(draft.value) !== saved.value)

  async function load () {
    const base = await api<{ mjml: string, placeholders: { key: string, label: string }[] }>('/mail-templates/builtin')
    placeholders.value = base.placeholders
    // new: a copy of another template (?von=id) or of the built-in one
    const source = isNew.value ? (route.query.von as string | undefined) : (route.params.id as string)
    if (source) {
      const { data, error } = await supabase.from('mail_templates').select('*').eq('id', source).maybeSingle()
      if (error || !data) {
        notify.error(error ? describeError(error) : 'Diese Vorlage gibt es nicht.')
        router.replace({ name: 'admin-mail-templates' })
        return
      }
      const t = data as MailTemplate
      draft.value = isNew.value
        ? { name: `${t.name} (Kopie)`, description: t.description, mjml: t.mjml, is_default: false }
        : { name: t.name, description: t.description, mjml: t.mjml, is_default: t.is_default }
    } else {
      draft.value = { name: '', description: '', mjml: base.mjml, is_default: false }
    }
    saved.value = isNew.value ? '' : JSON.stringify(draft.value)
    loading.value = false
  }

  // live preview, a moment after typing stops
  let timer = 0
  let ticket = 0
  watch(() => draft.value.mjml, mjml => {
    clearTimeout(timer)
    timer = window.setTimeout(async () => {
      const mine = ++ticket
      rendering.value = true
      try {
        const res = await api<{ html: string, errors: RenderError[] }>('/mail-templates/render', {
          method: 'POST', body: JSON.stringify({ organization_id: session.org!.id, mjml }),
        })
        if (mine === ticket) {
          errors.value = res.errors
          if (res.html) {
            html.value = res.html
          }
        }
      } catch (error) {
        errors.value = [{ line: null, message: error instanceof ApiError ? error.message : 'Vorschau nicht möglich' }]
      } finally {
        if (mine === ticket) {
          rendering.value = false
        }
      }
    }, 400)
  })

  async function save () {
    if (!(await form.value!.validate()).valid) {
      return
    }
    saving.value = true
    const row = { ...draft.value, name: draft.value.name.trim(), description: draft.value.description.trim() }
    const res = isNew.value
      ? await supabase.from('mail_templates').insert({ ...row, organization_id: session.org!.id }).select('id').single()
      : await supabase.from('mail_templates').update(row).eq('id', route.params.id as string).select('id').single()
    saving.value = false
    if (res.error) {
      notify.error(describeError(res.error))
      return
    }
    saved.value = JSON.stringify(draft.value)
    notify.success(errors.value.length > 0 ? 'Gespeichert – aber die Vorlage hat noch Fehler' : 'Gespeichert')
    if (isNew.value) {
      router.replace({ name: 'admin-mail-template', params: { id: res.data.id } })
    }
  }

  async function remove () {
    if (!(await confirm({ title: `Vorlage „${draft.value.name}“ löschen` }))) {
      return
    }
    const { error } = await supabase.from('mail_templates').delete().eq('id', route.params.id as string)
    if (error) {
      notify.error(describeError(error))
      return
    }
    saved.value = JSON.stringify(draft.value)
    loading.value = true
    notify.success('Vorlage gelöscht')
    router.push({ name: 'admin-mail-templates' })
  }

  onBeforeRouteLeave(async () => {
    if (dirty.value) {
      return await confirm({ title: 'Änderungen verwerfen?', text: 'Die Vorlage ist noch nicht gespeichert.', action: 'Verwerfen' })
    }
    return true
  })

  onMounted(load)
</script>

<style scoped>
.preview-card {
  position: sticky;
  top: 80px;
}

.preview-frame {
  display: flex;
  justify-content: center;
  overflow-x: auto;
  background: #e9e9e9;
  border-radius: 8px;
  padding: 8px 0;
}

.preview-frame iframe {
  height: 72vh;
  max-width: 100%;
  border: 0;
  transition: width 0.2s;
}
</style>
