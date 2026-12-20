<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'admin' }" title="Mailvorlagen">
      <v-btn color="primary" prepend-icon="mdi-plus" :to="{ name: 'admin-mail-template', params: { id: 'neu' } }">Neue Vorlage</v-btn>
    </PageTitle>

    <p class="text-medium-emphasis mb-4" style="max-width: 760px;">
      Vorlagen bestimmen, wie Mails aussehen: Kopf, Farben, Fußzeile. Sie sind in
      <a class="text-primary" href="https://documentation.mjml.io/" rel="noopener" target="_blank">MJML</a> geschrieben;
      <code v-pre>{{inhalt}}</code> wird beim Versand durch den Text der Mail ersetzt. Die Standardvorlage gilt für alle Mails ohne eigene
      Auswahl, auch für Anmeldebestätigungen und Einladungen.
    </p>

    <v-progress-linear v-if="loading" color="primary" indeterminate />

    <v-row>
      <v-col
        v-for="t in cards"
        :key="t.id ?? 'builtin'"
        cols="12"
        lg="4"
        sm="6"
      >
        <v-card class="h-100 d-flex flex-column" variant="flat">
          <div class="thumb">
            <iframe
              v-if="thumbs[t.id ?? 'builtin']"
              sandbox=""
              :srcdoc="thumbs[t.id ?? 'builtin']"
              tabindex="-1"
              title="Vorschau"
            />

            <v-skeleton-loader v-else class="h-100" type="image" />
          </div>

          <v-card-item>
            <v-card-title class="d-flex align-center ga-2">
              <span class="text-truncate">{{ t.name }}</span>
              <v-chip v-if="t.standard" color="primary" size="x-small" variant="tonal">Standard</v-chip>
            </v-card-title>

            <v-card-subtitle class="text-wrap">{{ t.description || (t.id ? '' : 'Mitgeliefert, nicht änderbar') }}</v-card-subtitle>
          </v-card-item>

          <v-spacer />

          <v-card-actions class="flex-wrap">
            <template v-if="t.id">
              <v-btn prepend-icon="mdi-pencil-outline" :to="{ name: 'admin-mail-template', params: { id: t.id } }" variant="text">Bearbeiten</v-btn>
              <v-btn v-if="!t.standard" variant="text" @click="makeDefault(t.id)">Als Standard</v-btn>
            </template>

            <v-btn
              v-else
              prepend-icon="mdi-content-copy"
              :to="{ name: 'admin-mail-template', params: { id: 'neu' } }"
              variant="text"
            >
              Kopieren und anpassen
            </v-btn>

            <v-spacer />

            <v-menu v-if="t.id">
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
                <v-list-item prepend-icon="mdi-content-copy" title="Duplizieren" :to="{ name: 'admin-mail-template', params: { id: 'neu' }, query: { von: t.id } }" />
                <v-list-item v-if="t.standard" prepend-icon="mdi-star-off-outline" title="Nicht mehr Standard" @click="clearDefault(t.id)" />
                <v-list-item prepend-icon="mdi-delete-outline" title="Löschen" @click="remove(t)" />
              </v-list>
            </v-menu>
          </v-card-actions>
        </v-card>
      </v-col>
    </v-row>
  </v-container>
</template>

<script lang="ts" setup>
  import type { MailTemplate } from '@/types/db'
  import { computed, onMounted, reactive, ref } from 'vue'
  import PageTitle from '@/components/PageTitle.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { api } from '@/utils/api'

  const session = useSessionStore()
  const notify = useNotify()

  const loading = ref(true)
  const templates = ref<MailTemplate[]>([])
  const builtin = ref('')
  const thumbs = reactive<Record<string, string>>({})

  // own templates, then the built-in one (the default while no own template is)
  const cards = computed(() => [
    ...templates.value.map(t => ({ ...t, standard: t.is_default })),
    { id: null, name: 'Eingebaute Vorlage', description: '', mjml: builtin.value, standard: !templates.value.some(t => t.is_default) },
  ])

  async function renderThumb (key: string, mjml: string) {
    try {
      const { html } = await api<{ html: string }>('/mail-templates/render', {
        method: 'POST', body: JSON.stringify({ organization_id: session.org!.id, mjml }),
      })
      thumbs[key] = html
    } catch {
      thumbs[key] = '<p style="font-family:sans-serif;padding:16px;color:#b00">Vorschau nicht möglich</p>'
    }
  }

  async function load () {
    loading.value = true
    const [{ data, error }, base] = await Promise.all([
      supabase.from('mail_templates').select('*').eq('organization_id', session.org!.id).order('name'),
      api<{ mjml: string }>('/mail-templates/builtin'),
    ])
    loading.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    templates.value = data as MailTemplate[]
    builtin.value = base.mjml
    await Promise.all(cards.value.map(t => renderThumb(t.id ?? 'builtin', t.mjml)))
  }

  async function setDefault (id: string, value: boolean, message: string) {
    const { error } = await supabase.from('mail_templates').update({ is_default: value }).eq('id', id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    for (const t of templates.value) {
      if (t.id === id) {
        t.is_default = value
      } else if (value) {
        t.is_default = false
      }
    }
    notify.success(message)
  }

  const makeDefault = (id: string) => setDefault(id, true, 'Ist jetzt die Standardvorlage')
  const clearDefault = (id: string) => setDefault(id, false, 'Jetzt gilt wieder die eingebaute Vorlage')

  async function remove (t: MailTemplate) {
    if (!(await confirm({
      title: `Vorlage „${t.name}“ löschen`,
      text: 'Mails, die sie benutzt haben, bekommen beim nächsten Versand die Standardvorlage. Schon versendete Mails bleiben, wie sie waren.',
    }))) {
      return
    }
    const { error } = await supabase.from('mail_templates').delete().eq('id', t.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    templates.value = templates.value.filter(x => x.id !== t.id)
    notify.success('Vorlage gelöscht')
  }

  onMounted(load)
</script>

<style scoped>
/* the mail at 600px, scaled into the card */
.thumb {
  position: relative;
  height: 220px;
  overflow: hidden;
  background: #f2f2f2;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

.thumb iframe {
  position: absolute;
  top: 0;
  left: 50%;
  width: 640px;
  height: 640px;
  border: 0;
  transform: translateX(-50%) scale(0.5);
  transform-origin: top center;
  pointer-events: none;
}
</style>
