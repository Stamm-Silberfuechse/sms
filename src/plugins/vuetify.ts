// Vuetify 4 with the SMS design tokens (see .claude/skills/sms-design). Themes are named light/dark
// so the "system" default follows the device; the organization's brand colors replace primary at
// runtime (applyBranding).
import type { ThemeInstance } from 'vuetify'
import { createVuetify } from 'vuetify'
import { de } from 'vuetify/locale'
import '@mdi/font/css/materialdesignicons.css'
import 'vuetify/styles'

export const THEME_KEY = 'sms-theme'

export default createVuetify({
  theme: {
    defaultTheme: localStorage.getItem(THEME_KEY) ?? 'system',
    themes: {
      light: {
        dark: false,
        colors: {
          primary: '#8d1d23',
          background: '#e0e0e0',
          contrast: '#000000',
          contrastInv: '#ffffff',
          darker: '#d3d3d3',
        },
      },
      dark: {
        dark: true,
        colors: {
          primary: '#cc666b',
          secondary: '#5cbbf6',
          contrast: '#ffffff',
          contrastInv: '#000000',
          darker: '#000000',
        },
      },
    },
  },
  locale: { locale: 'de', messages: { de } },
  defaults: {
    VBtn: { elevation: 0, class: 'text-none' },
    VCard: { rounded: 'lg' },
    // tables stay tables on phones (scrolling inside their card, never the page); the pages that matter show fewer columns there
    VDataTable: { mobile: false },
    VDataTableServer: { mobile: false },
    VTextField: { variant: 'outlined', density: 'compact', color: 'primary', hideDetails: 'auto' },
    VTextarea: { variant: 'outlined', density: 'compact', color: 'primary', hideDetails: 'auto' },
    VSelect: { variant: 'outlined', density: 'compact', color: 'primary', hideDetails: 'auto' },
    VAutocomplete: { variant: 'outlined', density: 'compact', color: 'primary', hideDetails: 'auto' },
    VCheckbox: { color: 'primary', density: 'compact' },
    VSwitch: { color: 'primary', density: 'compact', inset: true, hideDetails: 'auto' },
    VColorInput: { variant: 'outlined', density: 'compact', color: 'primary', hideDetails: 'auto', pipLocation: 'prepend-inner' },
    VCombobox: { variant: 'outlined', density: 'compact', color: 'primary', hideDetails: 'auto' },
    VDateInput: {
      variant: 'outlined', density: 'compact', color: 'primary', hideDetails: 'auto', prependIcon: '', prependInnerIcon: 'mdi-calendar-outline',
    },
    // a calm drop zone: outlined, not a filled primary block
    VFileUpload: { density: 'compact', hideDetails: 'auto', icon: 'mdi-cloud-upload-outline', browseText: 'Dateien auswählen', dividerText: 'oder' },
  },
})

export function applyBranding (theme: ThemeInstance, branding?: { primary?: string, primary_dark?: string }) {
  if (branding?.primary) {
    theme.themes.value.light!.colors.primary = branding.primary
  }
  if (branding?.primary_dark ?? branding?.primary) {
    theme.themes.value.dark!.colors.primary = (branding.primary_dark ?? branding.primary)!
  }
}
