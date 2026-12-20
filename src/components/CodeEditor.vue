<template>
  <div ref="root" :class="['code-editor', { 'code-editor--dark': theme.current.value.dark }]" />
</template>

<script lang="ts" setup>
  // A code editor (CodeMirror) for MJML/XML: line numbers, highlighting, wrapping, the app's theme.
  import { xml } from '@codemirror/lang-xml'
  import { Compartment, EditorState } from '@codemirror/state'
  import { oneDark } from '@codemirror/theme-one-dark'
  import { basicSetup, EditorView } from 'codemirror'
  import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import { useTheme } from 'vuetify'

  const props = withDefaults(defineProps<{ readonly?: boolean, minHeight?: string }>(), { readonly: false, minHeight: '420px' })
  const model = defineModel<string>({ required: true })

  const theme = useTheme()
  const root = ref<HTMLElement>()
  const look = new Compartment()
  const editable = new Compartment()
  let view: EditorView | null = null

  const lookFor = (dark: boolean) => dark ? oneDark : []

  onMounted(() => {
    view = new EditorView({
      parent: root.value!,
      state: EditorState.create({
        doc: model.value,
        extensions: [
          basicSetup,
          xml(),
          EditorView.lineWrapping,
          EditorView.theme({ '&': { minHeight: props.minHeight }, '.cm-scroller': { minHeight: props.minHeight } }),
          look.of(lookFor(theme.current.value.dark)),
          editable.of(EditorState.readOnly.of(props.readonly)),
          EditorView.updateListener.of(update => {
            if (update.docChanged) {
              model.value = update.state.doc.toString()
            }
          }),
        ],
      }),
    })
  })

  // changes from outside (loading a template) replace the text
  watch(model, text => {
    if (view && text !== view.state.doc.toString()) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
    }
  })
  watch(() => theme.current.value.dark, dark => view?.dispatch({ effects: look.reconfigure(lookFor(dark)) }))
  watch(() => props.readonly, ro => view?.dispatch({ effects: editable.reconfigure(EditorState.readOnly.of(ro)) }))

  onBeforeUnmount(() => view?.destroy())

  defineExpose({
    /** puts text at the cursor (or replaces the selection) */
    insert (text: string) {
      if (!view) {
        return
      }
      const { from, to } = view.state.selection.main
      view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length } })
      view.focus()
    },
    /** jumps to a line (for error messages) */
    goToLine (line: number) {
      if (!view) {
        return
      }
      const target = view.state.doc.line(Math.min(Math.max(1, line), view.state.doc.lines))
      view.dispatch({ selection: { anchor: target.from }, scrollIntoView: true })
      view.focus()
    },
  })
</script>

<style scoped>
.code-editor {
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
  overflow: hidden;
  font-size: 13px;
}

.code-editor :deep(.cm-editor.cm-focused) {
  outline: none;
}
</style>
