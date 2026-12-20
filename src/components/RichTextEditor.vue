<template>
  <div :class="['rte', { 'rte--focused': focused, 'rte--readonly': readonly }]">
    <div class="rte__label">{{ label }}</div>

    <div v-if="editor && !readonly" class="rte__toolbar">
      <v-btn-group density="compact" divided variant="text">
        <v-btn
          v-for="b in marks"
          :key="b.title"
          :active="b.active()"
          :aria-label="b.title"
          :icon="b.icon"
          size="small"
          @click="b.run"
        />
      </v-btn-group>

      <v-btn-group density="compact" divided variant="text">
        <v-btn
          v-for="b in blocks"
          :key="b.title"
          :active="b.active()"
          :aria-label="b.title"
          :icon="b.icon"
          size="small"
          @click="b.run"
        />
      </v-btn-group>

      <v-btn
        :active="editor.isActive('link')"
        aria-label="Link"
        icon="mdi-link-variant"
        size="small"
        variant="text"
        @click="editLink"
      />

      <v-spacer />

      <v-btn
        aria-label="Rückgängig"
        :disabled="!editor.can().undo()"
        icon="mdi-undo"
        size="small"
        variant="text"
        @click="editor.chain().focus().undo().run()"
      />

      <v-btn
        aria-label="Wiederholen"
        :disabled="!editor.can().redo()"
        icon="mdi-redo"
        size="small"
        variant="text"
        @click="editor.chain().focus().redo().run()"
      />
    </div>

    <EditorContent class="rte__content" :editor="editor" />

    <!-- inside the root element, so that classes of the parent (e.g. a form grid's "full") apply to the editor -->
    <FormDialog v-model="linkDialog" :on-submit="applyLink" submit-text="Übernehmen" title="Link">
      <v-text-field
        v-model="linkUrl"
        :autofocus="autofocus"
        label="Adresse"
        placeholder="https://…"
        prepend-inner-icon="mdi-link-variant"
      />

      <template #actions-start>
        <v-btn v-if="editor?.isActive('link')" prepend-icon="mdi-link-off" variant="text" @click="removeLink">Link entfernen</v-btn>
      </template>
    </FormDialog>
  </div>
</template>

<script lang="ts" setup>
  // Rich text for newsletters (TipTap): headings, bold/italic, lists, links. The server sanitizes
  // the HTML again before sending (sms-api), so only these elements reach the mail.
  import StarterKit from '@tiptap/starter-kit'
  import { EditorContent, useEditor } from '@tiptap/vue-3'
  import { onBeforeUnmount, ref, watch } from 'vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { autofocus } from '@/utils/device'

  const props = withDefaults(defineProps<{ label?: string, readonly?: boolean }>(), { label: 'Text', readonly: false })
  const html = defineModel<string>({ default: '' })
  const text = defineModel<string>('text', { default: '' })

  const focused = ref(false)
  const linkDialog = ref(false)
  const linkUrl = ref('')

  const editor = useEditor({
    content: html.value,
    editable: !props.readonly,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        code: false,
        codeBlock: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
      }),
    ],
    onUpdate: ({ editor: e }) => {
      html.value = e.isEmpty ? '' : e.getHTML()
      text.value = e.getText({ blockSeparator: '\n\n' })
    },
    onFocus: () => {
      focused.value = true
    },
    onBlur: () => {
      focused.value = false
    },
  })

  // content loaded later (e.g. after fetching the mail)
  watch(html, value => {
    if (editor.value && value !== editor.value.getHTML() && !(value === '' && editor.value.isEmpty)) {
      editor.value.commands.setContent(value, { emitUpdate: false })
    }
  })
  watch(() => props.readonly, ro => editor.value?.setEditable(!ro))

  const chain = () => editor.value!.chain().focus()
  const marks = [
    { title: 'Fett', icon: 'mdi-format-bold', run: () => chain().toggleBold().run(), active: () => !!editor.value?.isActive('bold') },
    { title: 'Kursiv', icon: 'mdi-format-italic', run: () => chain().toggleItalic().run(), active: () => !!editor.value?.isActive('italic') },
  ]
  const blocks = [
    { title: 'Überschrift', icon: 'mdi-format-header-2', run: () => chain().toggleHeading({ level: 2 }).run(), active: () => !!editor.value?.isActive('heading', { level: 2 }) },
    { title: 'Zwischenüberschrift', icon: 'mdi-format-header-3', run: () => chain().toggleHeading({ level: 3 }).run(), active: () => !!editor.value?.isActive('heading', { level: 3 }) },
    { title: 'Aufzählung', icon: 'mdi-format-list-bulleted', run: () => chain().toggleBulletList().run(), active: () => !!editor.value?.isActive('bulletList') },
    { title: 'Nummerierung', icon: 'mdi-format-list-numbered', run: () => chain().toggleOrderedList().run(), active: () => !!editor.value?.isActive('orderedList') },
  ]

  function editLink () {
    linkUrl.value = editor.value?.getAttributes('link').href ?? ''
    linkDialog.value = true
  }

  function applyLink () {
    const url = linkUrl.value.trim()
    if (!url) {
      removeLink()
      return true
    }
    chain().extendMarkRange('link').setLink({ href: /^(?:https?:|mailto:)/i.test(url) ? url : `https://${url}` }).run()
    return true
  }

  function removeLink () {
    chain().extendMarkRange('link').unsetLink().run()
    linkDialog.value = false
  }

  onBeforeUnmount(() => editor.value?.destroy())
</script>

<style scoped>
.rte {
  position: relative;
  border: 1px solid rgba(var(--v-border-color), 0.38);
  border-radius: 4px;
  transition: border-color 0.15s;
}

.rte:hover {
  border-color: rgba(var(--v-theme-on-surface), var(--v-high-emphasis-opacity));
}

.rte--focused,
.rte--focused:hover {
  border-color: rgb(var(--v-theme-primary));
  box-shadow: inset 0 0 0 1px rgb(var(--v-theme-primary));
}

.rte__label {
  position: absolute;
  top: -9px;
  left: 10px;
  padding: 0 4px;
  font-size: 12px;
  background: rgb(var(--v-theme-surface));
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

.rte--focused .rte__label {
  color: rgb(var(--v-theme-primary));
}

.rte__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  padding: 6px 6px 4px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

.rte__content :deep(.ProseMirror) {
  min-height: 240px;
  padding: 12px 16px;
  outline: none;
  line-height: 1.55;
}

.rte__content :deep(.ProseMirror p) {
  margin: 0 0 12px;
}

.rte__content :deep(.ProseMirror h2) {
  font-size: 1.35rem;
  margin: 16px 0 8px;
}

.rte__content :deep(.ProseMirror h3) {
  font-size: 1.1rem;
  margin: 12px 0 6px;
}

.rte__content :deep(.ProseMirror ul),
.rte__content :deep(.ProseMirror ol) {
  padding-left: 24px;
  margin: 0 0 12px;
}

.rte__content :deep(.ProseMirror a) {
  color: rgb(var(--v-theme-primary));
}
</style>
