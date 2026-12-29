import type { FieldDefinition } from './db'

/** a field the edit dialogs can render: a configured field definition or one of the fixed columns */
export type EditableField = Pick<FieldDefinition, 'key' | 'label' | 'type' | 'options' | 'required'> & {
  /** select items with separate value and label (instead of options) */
  items?: Array<{ value: string, title: string }>
  /** shown, but not editable and not saved (e.g. the member number, #132) */
  readonly?: boolean
  hint?: string
}
