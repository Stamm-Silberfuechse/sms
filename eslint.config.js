import vuetify from 'eslint-config-vuetify'

export default vuetify(
  {},
  { ignores: ['dist/**', 'e2e/out/**', 'deploy/api/node_modules/**'] },
  {
    // the browser tests are command line scripts; innerText there is Playwright's (rendered text)
    files: ['e2e/**'],
    rules: {
      'unicorn/no-process-exit': 'off',
      'unicorn/prefer-dom-node-text-content': 'off',
    },
  },
  {
    // one look for the same control: search fields are <SearchField> (src/components/ui), not a hand-built text field
    files: ['src/**/*.vue'],
    ignores: ['src/components/ui/**', 'src/components/CommandPalette.vue'],
    rules: {
      'vue/no-restricted-syntax': ['error', {
        selector: 'VElement[name=\'v-text-field\'] > VStartTag > VAttribute[directive=false][key.name=\'prepend-inner-icon\'][value.value=\'mdi-magnify\']',
        message: 'Use <SearchField> from @/components/ui/SearchField.vue for search fields (one look everywhere).',
      }],
    },
  },
)
