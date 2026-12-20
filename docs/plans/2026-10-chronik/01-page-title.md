# 01 Page titles align with the content

## Problem

Page titles start further right than the cards below them.

Cause (`src/components/PageTitle.vue`):
- **Without a back button:** the `<h1>` gets `ml-3`, i.e. 12 px of extra left margin, while the
  cards start at the container edge.
- **With a back button:** the arrow button is 48 px wide (40 px `comfortable` on phones) with
  `ml-n2` (-8 px). The arrow icon (24 px) sits centered in it, so the icon starts 4 px right of
  the content edge (8 px on desktop). It should line up with the card edge.

## Change

`src/components/PageTitle.vue` only:

1. Remove `{ 'ml-3': !back }` from the `<h1>` class list, so a title without a back button
   starts exactly at the content edge.
2. Make the back button's icon edge line up with the content: replace `class="ml-n2"` with
   `class="page-title__back"` and add

   ```css
   /* the arrow (not the button around it) lines up with the content below */
   .page-title__back {
     margin-inline-start: -12px;
   }

   @media (max-width: 599px) {
     .page-title__back {
       margin-inline-start: -8px; /* comfortable density: 40 px button, 24 px icon */
     }
   }
   ```

   (48 px button − 24 px icon = 24 px, so 12 px on each side; 40 − 24 = 16, so 8 px.)
3. Keep the gap between arrow and title (`gap: 4px` in `.page-title__main`).

Don't change anything else. Pages that build their own headings without `PageTitle` (the public
pages `pages/public/Gallery.vue` and `Registration.vue`) are already flush; leave them.

## Check

- Desktop 1400 px and phone 390 px: on `/kalender` (no back button) and `/mitglieder/<id>` (back
  button), the left edge of the title text (or of the arrow icon) is within 1 px of the left
  edge of the first card. Add this to `e2e/08-history-places-templates.mjs` part 6 (phones) and a
  desktop variant:

  ```js
  const titleLeft = await page.locator('.page-title h1').evaluate(el => el.getBoundingClientRect().left)
  const cardLeft = await page.locator('.v-card').first().evaluate(el => el.getBoundingClientRect().left)
  check(Math.abs(titleLeft - cardLeft) <= 1, 'title aligned with the cards', `${titleLeft} vs ${cardLeft}`)
  ```

  With a back button, measure the icon instead: `.page-title__back .v-icon`.
- Screenshots in `e2e/out/shots` look aligned; the `review` spec covers all pages.
