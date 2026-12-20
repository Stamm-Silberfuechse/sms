# 02 One "Haushalt" card on the member page

## Problem

The member page (`src/pages/members/Member.vue`) shows one `HouseholdCard` per household as a
separate card in the masonry grid, plus a separate tonal button "Weiterem Haushalt zuordnen"
(`HouseholdAssignDialog`). With two households (separated parents) that's three loose items.

## Target

One card **"Haushalt"** (title "Haushalte" when there are several). Inside it, each household is
a bordered section (`v-sheet border rounded="lg" class="pa-3"`), stacked with 12 px gap. At the
bottom of the card, the action "Weiterem Haushalt zuordnen" (or "Haushalt zuordnen" when there is
none) as a text button. When a person has no household and the viewer can't assign one, the card
is not shown.

```
┌ Haushalte ───────────────────────────────┐
│ ┌ Familie Hermighausen · als Kind  ✎ ┐   │
│ │ Bolnbachplatz 31/10, 46936 Weiter… │   │
│ │ [map]                               │   │
│ │ (06727) 01827  edelgard@…           │   │
│ │ Im Haushalt: Edelgard H. … ⋮        │   │
│ │ Hier austragen · Eigener Haushalt … │   │
│ └─────────────────────────────────────┘   │
│ ┌ Familie Zorbach · als Kind       ✎ ┐   │
│ │ …                                   │   │
│ └─────────────────────────────────────┘   │
│ + Weiterem Haushalt zuordnen              │
└───────────────────────────────────────────┘
```

## Changes

1. **`src/components/members/HouseholdCard.vue` → rename to `HouseholdSection.vue`** and change
   its root from `<v-card variant="flat">` to `<v-sheet border class="pa-3" rounded="lg">`:
   - the header (household name + role subtitle + edit pencil) becomes a `div.d-flex.align-start`
     with `div.text-title-medium` (name), `div.text-body-small.text-medium-emphasis` (role) and the
     `SectionEditDialog` activator on the right;
   - `v-card-text` → plain `div` with `mt-2`; the inner `v-list` keeps `density="compact"` and gets
     `class="pa-0 bg-transparent"`;
   - `v-card-actions` → `div.d-flex.flex-wrap.ga-1.mt-2` with the same buttons (size `small`);
   - props, events and logic stay exactly the same (`changed` event, `manageable`, `editable`,
     `personName`, the move-out dialog, the map).
   Update the only import in `Member.vue`.
2. **New `src/components/members/HouseholdsCard.vue`**:
   ```ts
   props: {
     households: Array<{ role: HouseholdRole, household: HouseholdWithMembers }>
     person: Pick<Person, 'id' | 'first_name' | 'last_name' | 'organization_id' | 'birthday'>
     manageable: boolean            // persons.write
     editableFor: (h) => boolean   // the existing editable rule per household
   }
   emits: changed
   ```
   Template: `<v-card v-if="households.length > 0 || manageable" variant="flat">`, `v-card-item`
   with title `households.length > 1 ? 'Haushalte' : 'Haushalt'`, then `v-card-text` with a
   `div.d-flex.flex-column.ga-3` of `HouseholdSection`s, then (if `manageable`) `v-card-actions`
   holding the existing `HouseholdAssignDialog` with its activator as
   `<v-btn prepend-icon="mdi-home-plus-outline" variant="text">`. Empty state (manageable, no
   household): `p.text-medium-emphasis` "Noch keinem Haushalt zugeordnet."
3. **`Member.vue`:** replace the `v-for` of `HouseholdCard` and the separate
   `HouseholdAssignDialog` block in the `MasonryGrid` with one
   `<HouseholdsCard key="households" … @changed="load" />`. Keep the existing `editable` expression
   (`session.can('persons.write') || (h.role === 'guardian' && session.canActFor(person.id))`) by
   passing it as `:editable-for`.

## Tests

- `e2e/06-households-organization.mjs` uses selectors like `.v-card:has-text("Familie …")` for
  household actions; change them to `.v-sheet:has-text(...)` scoped inside
  `.v-card:has(.v-card-title:text-matches("Haushalt"))`. Run the spec; it must pass unchanged in
  behavior (assign, add person, roles, leave).
- `e2e/08-history-places-templates.mjs` part 3 (household address + map, move out) uses
  `.v-card:has-text("Familie E2E-Haus")` – adapt the same way.
- Add a check in spec 06: a person in two households shows **one** card titled "Haushalte"
  with two sections.

## Acceptance

- One card, title singular/plural, sections bordered, map and actions inside each section.
- No behavior change: editing, adding persons, roles, removing, moving out, map, route link.
- Phone width 390 px: no horizontal scroll, buttons wrap.
