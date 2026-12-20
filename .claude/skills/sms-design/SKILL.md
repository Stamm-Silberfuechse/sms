---
name: sms-design
description: Visual design system of the SMS member platform (Vue 3 + Vuetify 3) - colors, typography, layout, component conventions, dialogs, feedback, wording. Load before building or changing any page, component, dialog or style in this repo, and when reviewing frontend changes for consistency.
---

# SMS design system

Distilled from the Firebase-era frontend (the old app is in the tag `firebase-final`)
and carried over into the rebuilt app on **Vuetify 4** (`src/plugins/vuetify.ts`,
`src/layouts/Default.vue`). Sections 1–7 are the rules for new work. Section 8 lists what the old
code did differently; follow the rule stated there.

Use the **Vuetify MCP** (`vuetify-mcp`) to look up component APIs and props instead of guessing,
and prefer a Vuetify component plus theme tokens over custom CSS.

## 1. Brand and color tokens

Everything is configured in `createVuetify({ theme })`. **Never write hex values in components**;
use the theme names below (`color="primary"`, `bg-primary`, `text-primary`,
`rgb(var(--v-theme-primary))` in CSS).

| Token | Light (`lightTheme`, default) | Dark (`darkTheme`) | Used for |
|---|---|---|---|
| `primary` | `#8d1d23` (Silberfuchs red) | `#cc666b` | buttons, active nav, headings, icons with meaning, focus. Replaced at runtime by the organization's `settings.branding` (`applyBranding`) |
| `secondary` | Vuetify default | `#5cbbf6` | rarely; not a second brand color |
| `background` | `#e0e0e0` (light grey canvas) | Vuetify default | page canvas behind cards |
| `surface` | Vuetify default (white) | Vuetify default | cards, dialogs, drawer |
| `contrast` / `contrastInv` | `#000` / `#fff` | `#fff` / `#000` | the "admin" role chip, inverted text |
| `darker` | `#d3d3d3` | `#000` | subtle separators / pressed areas |
| `success` / `error` / `info` / `warning` | Vuetify defaults | | status only (toasts, chips, validation) |

- Themes are named `light` and `dark`; the default is Vuetify 4's `system` (follows the device), the
  user can override it in Einstellungen (stored in `localStorage` `sms-theme`).
- Full-bleed brand pages (login, auth callback) use `layouts/Blank.vue`: `bg-primary` with one
  elevated white card on it.
- Red is the identity, so it is used **sparingly**: one primary action per view, active states, the
  page title. Large red areas only on the blank/login theme.
- Hover/disabled/emphasis: use Vuetify's emphasis classes (`text-medium-emphasis`, `text-disabled`)
  or `color="medium-emphasis"`, not grey hex values.

**Organization colors (palette)** (`organization_colors`, Verwaltung → Organisation → Farben): roles, group kinds, groups,
Halstücher and calendars take their color from the organization's palette. Each palette color has a light and a dark value
and is registered as the theme color `pal-<key>` in both themes (`utils/colors.ts`, `applyPalette` in `layouts/Default.vue`),
so `color="pal-orange"`, `text-pal-orange` etc. follow the mode. Color fields are always `ColorField.vue` (searchable,
with a link to the palette for admins); never offer a hard-coded list of Vuetify color names. Status colors
(`success`/`error`/...) and `primary` stay theme tokens, not palette colors.

The seeded palette keeps the former hues: Meute `pal-orange`, Trupp `pal-indigo`, Sippe `pal-blue-darken-4`, Rover
`pal-red-darken-4`; roles Stammesführung `pal-red`, Führungsrunde `pal-blue`, Kassenwart `pal-green`, Administration `contrast`.

## 2. Typography

| Use | Font | How |
|---|---|---|
| Body, inputs, tables | Roboto (`@fontsource/roboto`) | nothing to do |
| Page titles, big headings, brand wordmark "SMS" | **Quicksand** 600–700 | class `font-Quicksand` (+ `font-weight-bold`) |
| App bar title only | **Borel** (handwritten) | class `font-nistra` (historic name), 30px, in `Default.vue` |

- Page title: `<PageTitle title="…">`, which renders an `h1` with `heading text-primary font-Quicksand`.
  One per page; never style a second h1.
- Section headings inside cards: `v-card-title` (or `title=` prop). Don't hand-size them.
- All three fonts are self-hosted via `@fontsource/*` (imported in `main.ts`); never load fonts from
  Google or another CDN.
- **Vuetify 4 / MD3 type scale.** The MD2 classes (`text-h1`…`text-h6`, `text-subtitle-*`,
  `text-body-1/2`, `text-caption`, `text-overline`) no longer exist. In use: `text-display-medium`
  (welcome hero only), `text-headline-large`/`-small` (login card, member header), `text-title-large`
  / `text-title-small` (small section labels), `text-body-large` (default copy), `text-body-medium`,
  `text-body-small` (secondary lines). `font-weight-light` only for a lead-in line above a hero
  heading ("Willkommen beim").
- **Buttons are not uppercase**: `text-none` is a global VBtn default. Don't add `text-uppercase`.

## 3. Layout

- Shell (`layouts/Default.vue`): flat `v-app-bar` (logo 35px + Borel title + notification bell),
  left `v-navigation-drawer` in **rail mode that expands on hover** on desktop, a normal toggled
  drawer on mobile (`v-app-bar-nav-icon`). Drawer sections, top to bottom: main nav · *append:*
  one "Verwaltung" entry (shield icon; `pages/admin/Index.vue` lists the admin pages, which come
  from `utils/navigation.ts`; their `PageTitle` goes back there) · Einstellungen · account row
  (avatar, name, email, logout icon button with tooltip "Abmelden").
- The Borel app bar title sits high in its line box: it's moved down by `translateY(0.37em)`
  (measured), don't center it with padding.
- Nav items: `v-list-item` with `color="primary"`, an **outline** MDI icon (`mdi-…-outline`
  where it exists), German title. Groups via `v-list-group` with child items.
- Staging/dev builds: the app bar gets a grey diagonal stripe (`.app-bar-bg-staging`) and the
  title turns blue, so nobody confuses test and production.
- Content: `<v-container max-width="1460">` → `PageTitle` (actions go into its default slot; on
  phones they wrap below the title, the back arrow stays with the title) → `v-row`/`v-col` grid.
  Card grids: `cols="12" md="6" lg="4"`. Headings scale (`.heading`: 1.5–2 rem). On phones the
  title row is compact (back button `comfortable`, 4px heading margin, 12px below).
  Cards of very different heights (a member's record): `components/MasonryGrid.vue` (columns
  without gaps, like Google Keep; each child is a card, give it a `key`).
- **Vuetify 4 grid** uses CSS gap: no `dense` (use `density="compact"`), and alignment via classes
  (`class="align-center"`, `class="justify-space-between"`), not via `align`/`justify` props.
- What a user sees follows `useSessionStore()`: `session.can('persons.read')`, `session.isLeader`,
  `session.canActFor(id)`. Hide navigation and buttons the user can't use; the database enforces it
  anyway (RLS), the UI just doesn't offer it.
- Loading the whole app: centered `v-progress-linear` (primary, height 6, rounded, max-width 200).
  Loading a list/table: the component's own `loading` prop with a German `loading-text`
  ("Lade Mitglieder...").
- Spacing: Vuetify spacing helpers only (`ma-*`, `pa-*`, `mt-6` …), steps of 4px.

## 4. Components and their defaults

**Components first.** The same kind of control looks the same everywhere because it is the same component. Before you build a
search field, a toolbar, filter chips or an empty state from Vuetify parts, use the ones in `src/components/ui/`. A new control that
two pages need goes there too (typed props, German defaults, a header comment, an entry in this list). Lint (`vue/no-restricted-syntax`
in `eslint.config.js`) refuses a hand-built search field, and `e2e/26-ui-consistency.mjs` measures them in the browser.

| Component | Use for | Props / slots |
|---|---|---|
| `ui/SearchField` | every search box | `v-model`, `placeholder` (default "Suchen"; says what is searched when it is not obvious), `block` (fill a grid cell). Compact, outlined, magnifier, clear button, 320 px (full width on phones). The matching is yours: `matchesQuery()` from `utils/search.ts` |
| `ui/ListToolbar` | the bar above a list or table | slots `search`, `filters`, `actions`: search first and widest, filters after, actions at the end; wraps on phones |
| `ui/FilterChips` | "Aktiv / Alle" style choices | `v-model`, `items: { title, value }[]`, `multiple`, `mandatory` |
| `ui/EmptyState` | nothing here (yet) | `text`, `icon`, slot `action` |

Also shared: `FormDialog` (every form dialog), `PageTitle`, `PersonAvatar`, `GroupChip`, `MainCard`, `MasonryGrid`, `PublicAccountMenu`
(public pages), `CommandPalette` (Ctrl/⌘+K, `/`; shortcuts live in `utils/shortcuts.ts`).

Global defaults (in `createVuetify`): **`VBtn` elevation 0 + `text-none`**, **`VCard` rounded `lg`**,
**inputs `outlined` + `compact` + `color="primary"`** (VTextField, VTextarea, VSelect, VAutocomplete),
VSwitch `inset`. Don't repeat these props in templates.

- **Buttons:**
  - primary action: `color="primary"`, default (elevated-flat) variant, optional `prepend-icon`;
  - secondary/cancel: `variant="text"`;
  - icon-only: `icon="mdi-…"` + `variant="text"` + a `v-tooltip` with the German label.
  - Max one filled primary button per view/dialog.
- **Cards:** `variant="flat"` on the grey background (white surface, no shadow); use `border` for
  nested/list cards. Elevation only for floating things (menus, the login card `elevation="8"`).
  Dashboard tiles = `MainCard` (`hover`, 48px icon, centered title, `:to` route).
- **Inputs:** a `prepend-inner-icon` where it helps scanning (`mdi-email-outline`,
  `mdi-phone-outline`), German `label`, validation via `:rules` inside a `v-form` with
  `@submit.prevent`. Configured member fields render through `components/members/FieldInput.vue`
  (one component per field type) and display through `FieldList.vue`; edit them with
  `SectionEditDialog.vue`.
- **Tables:** `v-data-table`, `class="elevation-0"`, `items-per-page="25"`, `hover`, clickable rows
- **Admin tables** (models: `pages/admin/Logins.vue`, `pages/admin/Log.vue`): a toolbar grid above the table (search
  first and widest, then selects for filters, then an icon button "Spalten" whose menu toggles optional columns,
  remembered in `localStorage` with try/catch); `show-expand` with `@click:row` toggling the row; the expanded row is a
  two-column grid of label (`text-medium-emphasis`) and value; dimmed rows for inactive things (`row-props`); actions as
  small text buttons in the last column (`@click.stop`); `mobile-breakpoint="md"` (or `sm`) so phones get stacked rows.
  Large or growing data: `v-data-table-server` with filtering and paging in an RPC.
  (`:row-props="{ class: 'clickable' }"`), search with `matchesQuery()` from `utils/search.ts` on a computed list (`:filter-keys` only sees column keys: texts that are no column, e.g. first name or Fahrtenname, are never found), a
  `#top` area with search + filter chips. On phones (`smAndDown`) show only the essential columns and
  move the rest under the name.
- **Chips:** status/role/tier labels; `variant="tonal"` for roles, `variant="flat"` for toggleable
  filters (selected = strong color, unselected = `-lighten-4`).
- **Avatars:** `PersonAvatar` (initials, tonal primary) until photos are ported.
- **Empty/placeholder states:** `ui/EmptyState` (a short German sentence in `text-medium-emphasis`, an outline icon above it); never an empty card.
- Icons: Material Design Icons (`@mdi/font`), outline variants preferred, size via `size` prop.
- **Places:** `components/map/PlaceSearch.vue` for any address or location field (free text plus
  OpenStreetMap suggestions; `v-model` = text, `v-model:point` = `{ lat, lon }`, `@place` for the
  whole address). Show a point with `components/map/PlaceMap.vue` (Leaflet, pin in primary, starts
  still so the page scrolls), always loaded with `defineAsyncComponent`; next to it a "Route" link
  (`utils/geo.ts`).
- **Photos:** `PhotoGrid` zooms with `TileZoom` (buttons), ctrl+wheel and pinch, size remembered
  (`composables/tileSize.ts`); the lightbox shows `ZoomableImage` (wheel, pinch, double tap, drag).
- **History:** a `v-timeline` (`density="compact"`, small dots: primary for groups, success for
  milestones, grey otherwise), newest first, six entries plus "Alles anzeigen".
- **Public or not:** whenever photos are shown to those who manage them, show the decision with
  `utils/photoPublic.ts` (`TONES`: Öffentlich green globe, Bereit blue, Nicht öffentlich red,
  Noch offen grey) and its reason in words; never a bare status code.
- **Halstücher:** `components/awards/Halstuch.vue` (SVG neckerchief in the track color, badge in
  the stage color, `muted` for not yet reached); never draw them differently.
- **Permissions:** roles are edited with `components/admin/PermissionMatrix.vue` (areas × Lesen /
  Bearbeiten / Mehr); `utils/permissions.ts` is the list of areas. In the app check the expanded
  permission (`session.can('health.read')`), never the stored one.
- **Code:** `components/CodeEditor.vue` (CodeMirror, follows the theme) with a live preview next to
  it, as in the mail template editor.

## 5. Dialogs, confirmations, feedback

- **Change history:** `components/ChangeHistoryDialog.vue` (`subject-type` person/event/photo/gallery, `subject-id`, optional `title` and `names`), opened by an icon button `mdi-history` with title "Änderungen"; labels and values come from `utils/audit.ts`. New columns that should show nicely need a label there.
- **Photos:** `PhotoGrid` (square tiles, zoomable) and `PhotoWall` (justified rows, natural proportions, day separators) take the same props; `PhotoInfo` (details/edit) opens from the lightbox (`info` prop). Pure layout math lives in `utils/photoWall.ts`.
- **Live feed:** `components/feed/PostCard.vue` (post with photo layout, like), `PostComposer.vue` (text + photos, retry-safe), `EventLiveCard.vue` (newest posts on the event page); pure helpers `utils/feed.ts`, `utils/text.ts` (`linkify` escapes first).
- **Form dialogs: always `components/FormDialog.vue`**, never a hand-built `v-dialog` with a form:
  ```vue
  <FormDialog v-model="open" title="Neue Gruppe" submit-text="Anlegen" :on-submit="save" @open="reset">
    <template #activator="{ props }"><v-btn v-bind="props" color="primary">Anlegen</v-btn></template>
    <div class="form-grid">
      <v-text-field v-model="name" class="full" label="Name" :rules="[required]" />
      <v-select … />  <v-select … />
    </div>
  </FormDialog>
  ```
  It validates, shows the busy state, closes when `onSubmit` returns true. Phones: full screen with
  a toolbar (close · title · save), only the content scrolls. Desktop: card, buttons below (cancel
  text, primary flat). `readonly` makes an info dialog ("Schließen"). `#actions-start` for extra
  buttons (e.g. "Entfernen"). Widths: default 560, **640** for rich forms, 460 for small ones.
  **Images:** never show an original in a list. `PersonAvatar` loads the 128 px copy by itself; photo lists use `thumbnail_path`
  (480 px) or `variantPath(path, 'md')` (1024 px); new uploads go through `utils/images.ts` (sizes are constants there).
  **Edit dialogs build their form with `useDraft(open, () => props.record, build)`** (`composables/draft.ts`),
  never with a hand-written `reset()` or `structuredClone`: it copies reactive data safely, and fills the
  form when the record finishes loading after the dialog was opened (unsaved input is kept).
- **Form layout: `.form-grid`** (styles/main.css): one column on phones, two from 600 px, 16 px gap;
  `class="full"` spans both, `.form-section-title` for a small heading inside. Inputs reserve
  space for messages only when there is one (`hide-details="auto"` is a global default), so never
  add `mb-*` between fields.
- First field of a dialog: `:autofocus="autofocus"` (`utils/device.ts`), never plain `autofocus`:
  on touch devices the keyboard would cover half the screen.
- Dates: `v-date-input` (Vuetify 4 core), stored as `yyyy-MM-dd`; times: `v-text-field type="time"`.
  Files: `v-file-upload` (calm outlined drop zone by default). Colors: `v-color-input`.
  Rich text: `components/RichTextEditor.vue` (TipTap; headings, bold/italic, lists, links).
- Photos: `gallery/PhotoGrid.vue` (square tiles, selection mode, status badges for reviewers),
  `gallery/PhotoLightbox.vue` (full screen, arrow keys, swipe), `gallery/PhotoUploadButton.vue`
  (shrinks in the browser, shows progress). Avatars: `members/PersonAvatar.vue` with `photo-path`
  (signed URLs are batched), editing with `members/AvatarEditor.vue`.
- **Confirmations** (delete, irreversible): `composables/confirm.ts`, rendered once by
  `ConfirmDialog.vue`:
  `if (!(await confirm({ title: 'Gruppe „Falken“ löschen', text: '…', action: 'Löschen' }))) return`.
  Title names the action and the object; text one short sentence (default "Bist du sicher?").
- **Feedback:** after every write, `useNotify()` (`composables/notify.ts`, Vuetify's
  `v-snackbar-queue` in `App.vue`, bottom right): `notify.success('Gespeichert')`,
  `notify.error(describeError(error))`. `describeError` turns database errors into German sentences
  (and passes the database's own German permission messages through); never show a raw exception.
- Busy state: the triggering button gets `:loading`, the form is not hidden.

## 6. Wording

- German, informal **du** ("Bist du sicher?", "Dein Account"). Lowercase "du/dein" inside sentences
  (current code mixes "Du"; fix when touching it).
- Scouting tone is welcome where it fits ("Gut Pfad"), but UI labels stay plain and short:
  verbs on buttons ("Anlegen", "Speichern", "Löschen", "Abbrechen"), nouns in navigation.
- Domain terms as the Stamm uses them: Mitglied, Gruppe, Meute/Sippe/Rover, Stammesführung,
  Gruppenführung, Kassenwart, Fundsachen/Fundstücke (pick one: **Fundsachen** in UI).

## 7. Building something new: checklist

1. Page = `v-container max-width="1400"` → `PageTitle` (with `back` on detail pages) → grid of flat cards. Reach for `components/ui` first (section 4).
2. Colors only via theme tokens; red only for the primary action/active state.
3. Inputs outlined + compact; buttons flat, no uppercase; one primary per view.
4. Writes: loading on the button, `useNotify()` on result, `confirm()` before destructive actions.
5. Show only what `session.can(...)` allows; the database refuses the rest anyway.
6. Check both themes (light + dark) and a 360px-wide phone (no clipped table columns); the drawer
   must stay usable in rail mode. `e2e/run.sh review` screenshots every page and dialog on desktop
   and phone and reports horizontal overflow.
7. Look up props in the Vuetify MCP **for version 4** (several props and slot names changed from 3);
   prefer Vuetify components over hand-rolled ones. Labs components must be registered in
   `plugins/vuetify.ts` before use.

## 8. Inconsistencies in the current code (and the rule going forward)

| Found | Rule |
|---|---|
| Two notification systems: `vue3-toastify` (`toast.*`, ~140 calls) **and** a `v-snackbar-queue` in `Default.vue` | Done in the new app: only `useNotify()` (snackbar queue); `vue3-toastify` is gone |
| Quicksand and Borel loaded from **Google Fonts CDN** (twice) | Done: self-hosted via `@fontsource/*` |
| `vuetify-use-dialog` for confirmations | Replaced by `confirm()` (no extra dependency, works with Vuetify 4) |
| Brand red `#8d1d23` vs. logo/Authentik red `#8d1c22`/`#802429`/`#CC666B` across the stack | `primary` stays `#8d1d23` (light) / `#cc666b` (dark); don't introduce further reds |
| Dark theme defines no `background`/`surface` | Still open: Vuetify's dark defaults are used; check cards stay readable |
| Hex colors in SCSS for staging stripes (`#f0f0f0`, `#e0e0e0`, `#3f87a6`) | Acceptable only for the staging marker; nowhere else |
| `.font-nistra` is the Borel class (name is historic) | Keep the name for the app bar title; don't use Borel anywhere else |
| Mixed "Du"/"du", "Fundstücke"/"Fundsachen" | See section 6 |
| `elevation="12"` / `"8"` sprinkled on cards | Flat by default; elevation only for overlays and the login card |
