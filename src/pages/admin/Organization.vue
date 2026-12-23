<template>
  <v-container max-width="1400">
    <PageTitle :back="{ name: 'admin' }" title="Organisation" />

    <v-card variant="flat">
      <v-tabs v-model="tab" color="primary" show-arrows>
        <v-tab value="general">Allgemein</v-tab>
        <v-tab value="roles">Rollen</v-tab>
        <v-tab value="kinds">Gruppenarten</v-tab>
        <v-tab value="awards">Auszeichnungen</v-tab>
        <v-tab value="fields">Felder</v-tab>
        <v-tab value="calendars">Kalender</v-tab>
        <v-tab value="colors">Farben</v-tab>
        <v-tab value="mail">Mail</v-tab>
        <v-tab value="tags">Dokument-Tags</v-tab>
        <v-tab value="storage">Speicher</v-tab>
        <v-tab value="website">Website</v-tab>
      </v-tabs>

      <v-divider />

      <v-tabs-window v-model="tab">
        <!-- general: name, look, home -->
        <v-tabs-window-item value="general">
          <v-form ref="generalForm" class="pa-4 pa-sm-6" @submit.prevent="saveGeneral">
            <div class="form-grid">
              <v-text-field v-model="general.name" class="full" label="Name" :rules="[required]" />
              <v-text-field v-model="general.short_name" label="Kurzname" :rules="[required]" />
              <v-text-field v-model="general.app_title" label="Titel der App" />
              <div class="form-section-title full">Aussehen</div>
              <v-color-input v-model="general.primary" label="Hauptfarbe (hell)" mode="hex" :modes="['hex']" />
              <v-color-input v-model="general.primary_dark" label="Hauptfarbe (dunkel)" mode="hex" :modes="['hex']" />
              <v-text-field v-model="general.logo" class="full" label="Logo (Adresse eines Bildes)" placeholder="https://…" />
              <div class="form-section-title full">Heimatort</div>

              <PlaceSearch
                v-model="general.home"
                v-model:point="general.homePoint"
                class="full"
                label="z. B. das Pfadfinderheim"
              />

              <div class="full text-medium-emphasis text-body-small mt-n2">Karten starten hier, die Adresssuche bevorzugt Orte in der Nähe.</div>

              <div class="form-section-title full">Anmeldung zu Terminen</div>

              <v-switch
                v-model="general.signature"
                class="full"
                color="primary"
                data-test="signature-switch"
                hide-details
                label="Unterschrift bei der Anmeldung verlangen"
              />

              <div class="full text-medium-emphasis text-body-small mt-n2">
                An: wer sich zu einem Termin anmeldet, unterschreibt zum Schluss (verschlüsselt gespeichert, nur mit dem Recht „Unterschriften sehen“ lesbar).
                Aus: die Anmeldung wird ohne Unterschrift abgeschickt und gespeichert. Gilt für alle Termine.
              </div>

              <div class="form-section-title full">Kassenbuch</div>

              <v-text-field
                v-model="general.approvalLimit"
                data-test="approval-limit"
                hint="Buchungen ab diesem Betrag braucht eine zweite Person der Stammesführung zur Freigabe. Leer: keine Freigabe nötig."
                inputmode="decimal"
                label="Freigabegrenze (€)"
                persistent-hint
                :rules="[(v: string) => !v?.trim() || (parseCents(v) !== null && parseCents(v)! > 0) || 'Bitte einen Betrag wie 250,00 eingeben']"
              />
            </div>

            <div class="d-flex mt-6">
              <v-spacer />

              <v-btn
                color="primary"
                :disabled="!loaded"
                :loading="busy"
                type="submit"
                variant="flat"
              >Speichern</v-btn>
            </div>
          </v-form>
        </v-tabs-window-item>

        <!-- roles: edit existing; new roles need an Authentik group (provisioning) -->
        <v-tabs-window-item value="roles">
          <v-alert class="ma-4" density="compact" type="info" variant="tonal">
            Wer eine Rolle hat, legst du unter „Zugänge &amp; Rollen“ fest. Neue Rollen kommen über die Einrichtung
            (sms.config.yaml), weil zu jeder Rolle eine Gruppe in Authentik gehört.
          </v-alert>

          <v-list lines="three">
            <v-list-item v-for="r in roles" :key="r.key" :title="r.name">
              <template #prepend>
                <v-avatar :color="r.color" size="32" variant="tonal"><v-icon icon="mdi-shield-account-outline" size="18" /></v-avatar>
              </template>

              <v-list-item-subtitle class="text-wrap">{{ describePermissions(r.permissions) }}</v-list-item-subtitle>

              <template #append>
                <v-btn
                  aria-label="Rolle bearbeiten"
                  color="primary"
                  icon="mdi-pencil-outline"
                  size="small"
                  variant="text"
                  @click="editRole(r)"
                />
              </template>
            </v-list-item>
          </v-list>
        </v-tabs-window-item>

        <v-tabs-window-item value="kinds">
          <v-list>
            <v-list-item v-for="k in organization.kinds" :key="k.key" :title="k.name">
              <template #prepend><v-icon class="mr-2" :color="k.color" icon="mdi-circle" size="16" /></template>

              <template #append>
                <v-btn
                  aria-label="Bearbeiten"
                  color="primary"
                  icon="mdi-pencil-outline"
                  size="small"
                  variant="text"
                  @click="editKind(k)"
                />

                <v-btn
                  aria-label="Löschen"
                  icon="mdi-delete-outline"
                  size="small"
                  variant="text"
                  @click="removeKind(k)"
                />
              </template>
            </v-list-item>
          </v-list>

          <v-card-actions><v-btn prepend-icon="mdi-plus" variant="text" @click="editKind(null)">Gruppenart</v-btn></v-card-actions>
        </v-tabs-window-item>

        <v-tabs-window-item value="awards">
          <v-list>
            <template v-for="t in organization.awards" :key="t.key">
              <v-list-item :title="t.name">
                <template #prepend><AwardBadge class="mr-3" :color="t.color" :kind="t.kind" :size="36" /></template>

                <template #append>
                  <v-btn prepend-icon="mdi-plus" size="small" variant="text" @click="editStage(null, t.key)">Stufe</v-btn>

                  <v-btn
                    aria-label="Bearbeiten"
                    color="primary"
                    icon="mdi-pencil-outline"
                    size="small"
                    variant="text"
                    @click="editTrack(t)"
                  />

                  <v-btn
                    aria-label="Löschen"
                    icon="mdi-delete-outline"
                    size="small"
                    variant="text"
                    @click="removeTrack(t)"
                  />
                </template>
              </v-list-item>

              <v-list-item
                v-for="st in t.stages"
                :key="st.key"
                class="pl-12"
                :subtitle="stageSubtitle(st)"
                :title="st.name"
              >
                <template #prepend><AwardBadge
                  :badge="st.badge_color"
                  class="mr-3"
                  :color="t.color"
                  :kind="t.kind"
                  :size="28"
                /></template>

                <template #append>
                  <v-btn
                    aria-label="Bearbeiten"
                    color="primary"
                    icon="mdi-pencil-outline"
                    size="small"
                    variant="text"
                    @click="editStage(st, t.key)"
                  />

                  <v-btn
                    aria-label="Löschen"
                    icon="mdi-delete-outline"
                    size="small"
                    variant="text"
                    @click="removeStage(st)"
                  />
                </template>
              </v-list-item>
            </template>

            <v-list-item v-if="organization.awards.length === 0" class="text-medium-emphasis" title="Noch keine Auszeichnungen." />
          </v-list>

          <v-card-actions><v-btn prepend-icon="mdi-plus" variant="text" @click="editTrack(null)">Auszeichnung</v-btn></v-card-actions>
        </v-tabs-window-item>

        <v-tabs-window-item value="fields">
          <p class="text-body-medium text-medium-emphasis px-4 px-sm-6 pt-4 mb-0">
            Eigene Felder erscheinen auf den Seiten der Mitglieder im jeweiligen Bereich. Ausgeblendete Felder behalten ihre Werte.
          </p>

          <section v-for="(label, section) in SECTIONS" :key="section" class="field-section">
            <div class="d-flex align-center ga-3 px-4 px-sm-6 pt-5 pb-1">
              <v-icon color="medium-emphasis" :icon="SECTION_ICONS[section]" />

              <div class="flex-grow-1">
                <h2 class="text-title-medium">{{ label }}</h2>
                <div class="text-body-small text-medium-emphasis">{{ SECTION_HINTS[section] }}</div>
              </div>

              <v-btn
                prepend-icon="mdi-plus"
                size="small"
                variant="tonal"
                @click="editField(null, section)"
              >Feld</v-btn>
            </div>

            <v-list class="px-2 px-sm-4" lines="two">
              <v-list-item
                v-for="f in fieldsIn(section)"
                :key="f.key"
                :class="{ 'text-disabled': !f.active }"
                rounded="lg"
                :subtitle="`${FIELD_TYPES[f.type]}${f.type === 'select' ? `: ${(f.options ?? []).join(', ')}` : ''}`"
                :title="f.label"
                @click="editField(f)"
              >
                <template #prepend>
                  <v-icon :icon="TYPE_ICONS[f.type]" />
                </template>

                <template #append>
                  <v-chip v-if="f.required" class="mr-1" size="x-small" variant="tonal">Pflichtfeld</v-chip>
                  <v-chip v-if="!f.active" class="mr-1" size="x-small" variant="outlined">ausgeblendet</v-chip>

                  <v-btn
                    aria-label="Bearbeiten"
                    color="primary"
                    icon="mdi-pencil-outline"
                    size="small"
                    variant="text"
                    @click.stop="editField(f)"
                  />
                </template>
              </v-list-item>

              <v-list-item v-if="fieldsIn(section).length === 0" class="text-medium-emphasis" subtitle="Noch keine eigenen Felder." />
            </v-list>

            <v-divider v-if="section !== 'bank'" class="mx-4 mx-sm-6" />
          </section>
        </v-tabs-window-item>

        <v-tabs-window-item value="calendars">
          <GoogleCalendar ref="googleCard" />

          <v-list lines="two">
            <v-list-item
              v-for="c in organization.calendars"
              :key="c.id"
              :subtitle="[c.description, c.visibility === 'groups' ? `Nur für: ${c.group_ids.map(id => organization.groupById.get(id)?.name).filter(Boolean).join(', ') || 'niemanden'}` : (c.group_ids.length > 0 ? `Gruppen: ${c.group_ids.map(id => organization.groupById.get(id)?.name).filter(Boolean).join(', ')}` : ''), c.registration_enabled ? 'Anmeldungen möglich' : '', c.in_chronik ? 'In der Chronik' : '', c.on_website ? 'Auf der Website' : '', c.google_calendar_id ? 'Kopie in Google' : ''].filter(Boolean).join(' · ')"
              :title="c.name"
            >
              <template #append>
                <v-btn
                  aria-label="Bearbeiten"
                  color="primary"
                  icon="mdi-pencil-outline"
                  size="small"
                  variant="text"
                  @click="editCalendar(c)"
                />

                <v-btn
                  aria-label="Löschen"
                  icon="mdi-delete-outline"
                  size="small"
                  variant="text"
                  @click="removeCalendar(c)"
                />
              </template>
            </v-list-item>
          </v-list>

          <v-card-actions><v-btn prepend-icon="mdi-plus" variant="text" @click="editCalendar(null)">Kalender</v-btn></v-card-actions>
        </v-tabs-window-item>

        <v-tabs-window-item value="colors">
          <p class="text-body-medium text-medium-emphasis px-4 px-sm-6 pt-4 mb-0">
            Diese Farben stehen überall zur Auswahl (Rollen, Gruppen, Gruppenarten, Halstücher, Kalender). Jede Farbe hat einen Wert
            für das helle und einen für das dunkle Design; ohne dunklen Wert wird ein hellerer Ton berechnet.
          </p>

          <v-list class="px-2 px-sm-4" lines="two">
            <v-list-item
              v-for="c in organization.colors"
              :key="c.key"
              rounded="lg"
              :subtitle="`${c.light}${c.dark ? ` · dunkel ${c.dark}` : ' · dunkel berechnet'} · ${usageText(c.key)}`"
              :title="c.name"
              @click="editColor(c)"
            >
              <template #prepend>
                <div class="swatches mr-4">
                  <span class="swatch light" :style="{ background: c.light }" title="Helles Design" />
                  <span class="swatch dark" :style="{ background: c.dark ?? darkVariant(c.light) }" title="Dunkles Design" />
                </div>
              </template>

              <template #append>
                <v-btn
                  aria-label="Bearbeiten"
                  color="primary"
                  icon="mdi-pencil-outline"
                  size="small"
                  variant="text"
                  @click.stop="editColor(c)"
                />

                <v-btn
                  aria-label="Löschen"
                  icon="mdi-delete-outline"
                  size="small"
                  variant="text"
                  @click.stop="removeColor(c)"
                />
              </template>
            </v-list-item>

            <v-list-item v-if="organization.colors.length === 0" class="text-medium-emphasis" title="Noch keine Farben." />
          </v-list>

          <v-card-actions><v-btn prepend-icon="mdi-plus" variant="text" @click="editColor(null)">Farbe</v-btn></v-card-actions>
        </v-tabs-window-item>

        <v-tabs-window-item value="mail">
          <MailSettings @saved="refresh" />
        </v-tabs-window-item>

        <v-tabs-window-item value="tags">
          <FileTagsTab />
        </v-tabs-window-item>

        <v-tabs-window-item value="storage">
          <StorageTarget />
        </v-tabs-window-item>

        <v-tabs-window-item value="website">
          <WebsiteTokens />
        </v-tabs-window-item>
      </v-tabs-window>
    </v-card>

    <!-- one dialog, its content depends on what is edited -->
    <FormDialog v-model="dialog.open" :max-width="dialog.kind === 'role' ? 780 : 640" :on-submit="saveDialog" :title="dialog.title">
      <div v-if="dialog.kind === 'role'" class="form-grid">
        <v-text-field v-model="dialog.data.name" label="Name" :rules="[required]" />
        <ColorField v-model="dialog.data.color" label="Farbe" />

        <PermissionMatrix v-model="dialog.data.permissions" :can="session.can" class="full" />
      </div>

      <div v-else-if="dialog.kind === 'track'" class="form-grid">
        <v-text-field v-model="dialog.data.name" label="Name" placeholder="z. B. Oranges Halstuch oder Musikverein-Nadel" :rules="[required]" />

        <v-select
          v-model="dialog.data.kind"
          hint="Das Halstuch kennen die Pfadfinder; die Nadel passt zu Jahren im Verein, Preisen und mehr"
          item-title="title"
          item-value="value"
          :items="TRACK_KINDS"
          label="Art"
          persistent-hint
        />

        <ColorField v-model="dialog.data.color" :label="dialog.data.kind === 'nadel' ? 'Farbe des Bandes' : 'Farbe des Halstuchs'" />
        <div class="d-flex align-center"><AwardBadge :color="dialog.data.color" :kind="dialog.data.kind" :size="48" /></div>
      </div>

      <div v-else-if="dialog.kind === 'stage'" class="form-grid">
        <v-text-field v-model="dialog.data.name" label="Name" placeholder="z. B. Sternwolf" :rules="[required]" />

        <ColorField v-model="dialog.data.badge_color" :label="organization.trackByKey.get(dialog.data.track)?.kind === 'nadel' ? 'Farbe der Nadel' : 'Farbe des Abzeichens'" />

        <v-text-field
          v-model="dialog.data.years"
          hint="Nach wie vielen Jahren es verliehen wird (z. B. 5, 10, 20); nur zur Anzeige, leer lassen wenn nicht zutreffend"
          inputmode="numeric"
          label="Jahre"
          persistent-hint
          :rules="[(v: string) => !v || /^[1-9]\d{0,2}$/.test(String(v)) || 'Eine ganze Zahl']"
        />

        <div class="d-flex align-center">
          <AwardBadge
            :badge="dialog.data.badge_color"
            :color="organization.trackByKey.get(dialog.data.track)?.color ?? 'grey'"
            :kind="organization.trackByKey.get(dialog.data.track)?.kind"
            :size="48"
          />
        </div>
      </div>

      <div v-else-if="dialog.kind === 'kind'" class="form-grid">
        <v-text-field v-model="dialog.data.name" label="Name" :rules="[required]" />
        <ColorField v-model="dialog.data.color" label="Farbe" />
      </div>

      <div v-else-if="dialog.kind === 'field'" class="form-grid">
        <v-text-field v-model="dialog.data.label" class="full" label="Bezeichnung" :rules="[required]" />
        <v-select v-model="dialog.data.section" :disabled="!dialog.isNew" :items="sectionItems" label="Bereich" />
        <v-select v-model="dialog.data.type" :disabled="!dialog.isNew" :items="typeItems" label="Art" />

        <v-combobox
          v-if="dialog.data.type === 'select'"
          v-model="dialog.data.options"
          chips
          class="full"
          closable-chips
          label="Auswahlmöglichkeiten"
          multiple
          :rules="[(v: string[]) => v?.length > 0 || 'Mindestens eine Möglichkeit']"
        />

        <v-switch v-model="dialog.data.required" label="Pflichtfeld" />
        <v-switch v-model="dialog.data.active" label="Angezeigt" />
      </div>

      <div v-else-if="dialog.kind === 'calendar'" class="form-grid">
        <v-text-field v-model="dialog.data.name" label="Name" :rules="[required]" />
        <ColorField v-model="dialog.data.color" clearable hint="Leer: eine Farbe nach Reihenfolge" label="Farbe" />

        <v-textarea
          v-model="dialog.data.description"
          auto-grow
          class="full"
          label="Beschreibung"
          rows="2"
        />

        <GroupSelect
          v-model="dialog.data.group_ids"
          class="full"
          closable-chips
          hint="Neue Termine dieses Kalenders bekommen diese Gruppen vorgeschlagen."
          label="Gruppen"
          persistent-hint
        />

        <v-select
          v-model="dialog.data.visibility"
          class="full"
          :items="[{ title: 'Alle Mitglieder', value: 'all' }, { title: 'Nur die zugeordneten Gruppen (mit Familien und Leitung)', value: 'groups' }]"
          label="Sichtbar für"
        />

        <v-switch
          v-model="dialog.data.registration_enabled"
          class="full"
          hint="Termine dieses Kalenders können dann eine Anmeldung über einen öffentlichen Link bekommen."
          label="Anmeldungen möglich"
          persistent-hint
        />

        <v-switch
          v-model="dialog.data.in_chronik"
          class="full"
          hint="Der Standard für alle Termine dieses Kalenders; einzelne Termine können davon abweichen."
          label="Termine kommen in die Chronik"
          persistent-hint
        />

        <v-switch
          v-model="dialog.data.on_website"
          class="full"
          data-test="calendar-on-website"
          hint="Die Website zeigt dann Titel, Zeit und Gruppen der Termine (keine Beschreibung, keinen Ort, keine Anmeldung)."
          label="Termine auf der Website"
          persistent-hint
        />

        <!-- one-way copy into Google Calendar (#8) -->
        <div class="form-section-title full">Google Kalender</div>

        <v-text-field
          v-model="dialog.data.google_calendar_id"
          class="full"
          data-test="google-calendar-id"
          hint="In Google: Einstellungen des Kalenders → „Kalender integrieren“ → Kalender-ID. Leer: keine Kopie."
          label="Google-Kalender-ID"
          persistent-hint
          :rules="[(v: string) => !v?.trim() || /^[\w.@#+-]{3,200}$/.test(v.trim()) || 'Keine gültige Kalender-ID']"
        >
          <template v-if="dialog.data.google_calendar_id?.trim()" #append-inner>
            <v-btn
              data-test="google-calendar-check"
              :loading="checking"
              size="small"
              variant="text"
              @click="checkGoogle(dialog.data.google_calendar_id)"
            >Prüfen</v-btn>
          </template>
        </v-text-field>

        <v-switch
          v-if="dialog.data.google_calendar_id?.trim()"
          v-model="dialog.data.google_details"
          class="full"
          hint="Aus: In Google stehen nur Titel und Zeit. An: auch Ort, Beschreibung, Gruppen und der Link zur Anmeldung. Teilnehmende nie."
          label="Ort und Beschreibung mitschicken"
          persistent-hint
        />
      </div>

      <div v-else-if="dialog.kind === 'color'" class="form-grid">
        <v-text-field
          v-model="dialog.data.name"
          class="full"
          label="Name"
          placeholder="z. B. Meute-Orange"
          :rules="[required]"
        />

        <v-color-input
          v-model="dialog.data.light"
          label="Helles Design"
          mode="hex"
          :modes="['hex']"
          :rules="[hex]"
        />

        <v-color-input
          v-model="dialog.data.dark"
          clearable
          hint="Leer: wird aus der hellen Farbe berechnet"
          label="Dunkles Design"
          mode="hex"
          :modes="['hex']"
          persistent-hint
          :rules="[(v: string | null) => !v || hex(v)]"
        />

        <div class="full preview">
          <div class="preview-pane light">
            <v-chip :color="dialog.data.light" variant="flat">Beispiel</v-chip>
            <v-chip :color="dialog.data.light" variant="tonal">Beispiel</v-chip>
            <v-icon :color="dialog.data.light" icon="mdi-circle" />
          </div>

          <div class="preview-pane dark">
            <v-chip :color="previewDark" variant="flat">Beispiel</v-chip>
            <v-chip :color="previewDark" variant="tonal">Beispiel</v-chip>
            <v-icon :color="previewDark" icon="mdi-circle" />
          </div>
        </div>
      </div>
    </FormDialog>
  </v-container>
</template>

<script lang="ts" setup>
  import type { Calendar } from '@/stores/organization'
  import type { AwardStage, AwardTrack, FieldDefinition, FieldSection, FieldType, GroupKind, Permission, Role } from '@/types/db'
  import type { PaletteColor } from '@/utils/colors'
  import type { Point } from '@/utils/geo'
  import { computed, onMounted, reactive, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import FileTagsTab from '@/components/admin/FileTagsTab.vue'
  import GoogleCalendar from '@/components/admin/GoogleCalendar.vue'
  import MailSettings from '@/components/admin/MailSettings.vue'
  import PermissionMatrix from '@/components/admin/PermissionMatrix.vue'
  import StorageTarget from '@/components/admin/StorageTarget.vue'
  import WebsiteTokens from '@/components/admin/WebsiteTokens.vue'
  import AwardBadge from '@/components/awards/AwardBadge.vue'
  import ColorField from '@/components/ColorField.vue'
  import FormDialog from '@/components/FormDialog.vue'
  import GroupSelect from '@/components/groups/GroupSelect.vue'
  import PlaceSearch from '@/components/map/PlaceSearch.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { api, ApiError } from '@/utils/api'
  import { darkVariant, isHex, paletteKey, themeColor } from '@/utils/colors'
  import { toKey } from '@/utils/keys'
  import { centsToInput, parseCents } from '@/utils/money'
  import { describePermissions } from '@/utils/permissions'

  const SECTIONS: Record<FieldSection, string> = { general: 'Allgemein', health: 'Gesundheit', bank: 'Bankverbindung' }
  const FIELD_TYPES: Record<FieldType, string> = {
    text: 'Text', textarea: 'Langer Text', number: 'Zahl', date: 'Datum', boolean: 'Ja/Nein', select: 'Auswahl', email: 'E-Mail', tel: 'Telefon',
  }
  const SECTION_ICONS: Record<FieldSection, string> = { general: 'mdi-card-account-details-outline', health: 'mdi-medical-bag', bank: 'mdi-bank-outline' }
  const SECTION_HINTS: Record<FieldSection, string> = {
    general: 'Für alle sichtbar, die das Mitglied sehen dürfen',
    health: 'Nur für Leitung und Rollen mit Gesundheitsdaten',
    bank: 'Nur für Rollen mit Zugriff auf Bankdaten',
  }
  const TYPE_ICONS: Record<FieldType, string> = {
    text: 'mdi-form-textbox', textarea: 'mdi-text-long', number: 'mdi-numeric', date: 'mdi-calendar-outline',
    boolean: 'mdi-toggle-switch-outline', select: 'mdi-form-dropdown', email: 'mdi-email-outline', tel: 'mdi-phone-outline',
  }
  const sectionItems = Object.entries(SECTIONS).map(([value, title]) => ({ value, title }))
  const typeItems = Object.entries(FIELD_TYPES).map(([value, title]) => ({ value, title }))

  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notify = useNotify()
  const route = useRoute()
  const router = useRouter()
  const tab = ref(typeof route.query.tab === 'string' ? route.query.tab : 'general')
  watch(tab, t => router.replace({ query: { ...route.query, tab: t === 'general' ? undefined : t } }))
  const busy = ref(false)
  // saving before the stored values arrived would overwrite them with empty ones
  const loaded = ref(false)
  const roles = ref<Role[]>([])
  const generalForm = ref<{ validate: () => Promise<{ valid: boolean }> }>()
  const general = reactive({
    name: '', short_name: '', app_title: '', primary: '', primary_dark: '', logo: '',
    home: '', homePoint: null as Point | null, signature: true, approvalLimit: '',
  })

  const required = (v: unknown) => (typeof v === 'string' ? !!v.trim() : !!v) || 'Bitte ausfüllen'
  const hex = (v: string | null) => isHex(v) || 'Bitte eine Farbe als #rrggbb'
  const orgId = computed(() => session.org!.id)
  const fieldsIn = (section: FieldSection) => organization.fields.filter(f => f.section === section).toSorted((a, b) => a.sort - b.sort)

  async function load () {
    const [o, r] = await Promise.all([
      supabase.from('organizations').select('*').eq('id', orgId.value).single(),
      supabase.from('roles').select('*').eq('organization_id', orgId.value).order('sort'),
    ])
    const settings = o.data?.settings ?? {}
    Object.assign(general, {
      name: o.data?.name ?? '', short_name: o.data?.short_name ?? '', app_title: settings.app_title ?? '',
      primary: settings.branding?.primary ?? '', primary_dark: settings.branding?.primary_dark ?? '', logo: settings.branding?.logo ?? '',
      home: settings.home?.label ?? '', homePoint: settings.home ? { lat: settings.home.lat, lon: settings.home.lon } : null,
      signature: settings.registration?.signature !== false,
      approvalLimit: centsToInput(settings.ledger?.approval_limit_cents),
    })
    roles.value = (r.data ?? []) as Role[]
    loaded.value = !o.error
  }

  /** after changes: organization store and session (branding, permissions) reload */
  async function refresh () {
    await session.load()
    await organization.reload(orgId.value)
  }

  async function saveGeneral () {
    if (!(await generalForm.value!.validate()).valid) {
      return
    }
    busy.value = true
    const { data: current } = await supabase.from('organizations').select('settings').eq('id', orgId.value).single()
    const settings = {
      ...current?.settings,
      app_title: general.app_title || undefined,
      branding: { ...current?.settings?.branding, primary: general.primary || undefined, primary_dark: general.primary_dark || undefined, logo: general.logo || undefined },
      home: general.homePoint ? { label: general.home, ...general.homePoint } : undefined,
      // only the exception is stored: no signature
      registration: { ...current?.settings?.registration, signature: general.signature ? undefined : false },
      // whole cents; none: no second signature (ledger, issue #305)
      ledger: { ...current?.settings?.ledger, approval_limit_cents: general.approvalLimit.trim() ? parseCents(general.approvalLimit) : undefined },
    }
    const { error } = await supabase.from('organizations')
      .update({ name: general.name.trim(), short_name: general.short_name.trim(), settings })
      .eq('id', orgId.value)
    busy.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Gespeichert')
    await refresh()
    await load()
  }

  // ---- dialog for roles, group kinds, fields, calendars
  type DialogKind = 'role' | 'kind' | 'field' | 'calendar' | 'track' | 'stage' | 'color'
  const dialog = reactive({ open: false, kind: 'role' as DialogKind, title: '', isNew: false, data: {} as Record<string, any>, original: null as any })

  function openDialog (kind: DialogKind, title: string, data: Record<string, unknown>, original: unknown) {
    Object.assign(dialog, { open: true, kind, title, data: structuredClone(data), original, isNew: !original })
  }
  const editRole = (r: Role) => openDialog('role', `Rolle „${r.name}“`, { name: r.name, color: r.color, permissions: [...r.permissions] }, r)
  const editKind = (k: GroupKind | null) => openDialog('kind', k ? 'Gruppenart bearbeiten' : 'Neue Gruppenart', k ? { name: k.name, color: k.color } : { name: '', color: organization.colorItems[0]?.value ?? 'grey' }, k)
  function editField (f: FieldDefinition | null, section: FieldSection = 'general') {
    return openDialog('field', f ? 'Feld bearbeiten' : 'Neues Feld',
                      f ? { ...f, options: [...(f.options ?? [])] } : { label: '', section, type: 'text', options: [], required: false, active: true }, f)
  }
  function editCalendar (c: Calendar | null) {
    return openDialog('calendar', c ? 'Kalender bearbeiten' : 'Neuer Kalender',
                      c ? { name: c.name, color: c.color, description: c.description, registration_enabled: c.registration_enabled, in_chronik: c.in_chronik, on_website: c.on_website, visibility: c.visibility, group_ids: [...c.group_ids], google_calendar_id: c.google_calendar_id ?? '', google_details: c.google_details } : { name: '', color: null, description: '', registration_enabled: false, in_chronik: true, on_website: false, visibility: 'all', group_ids: [], google_calendar_id: '', google_details: true }, c)
  }

  // may the service account write into this Google calendar? (#8)
  const checking = ref(false)
  const googleCard = ref<{ load: () => Promise<void> } | null>(null)
  async function checkGoogle (id: string) {
    checking.value = true
    try {
      const r = await api<{ ok: boolean, name?: string, error?: string }>('/admin/google-calendar/check', { method: 'POST', body: JSON.stringify({ org: orgId.value, google_calendar_id: id.trim() }) })
      if (r.ok) {
        notify.success(r.name ? `Zugriff auf „${r.name}“ klappt` : 'Zugriff klappt')
      } else {
        notify.error(r.error ?? 'Kein Zugriff')
      }
    } catch (error) {
      notify.error(error instanceof ApiError ? error.message : 'Das hat nicht geklappt.')
    } finally {
      checking.value = false
    }
  }

  function editTrack (t: AwardTrack | null) {
    return openDialog('track', t ? 'Auszeichnung bearbeiten' : 'Neue Auszeichnung',
                      t ? { name: t.name, color: t.color, kind: t.kind } : { name: '', color: organization.colorItems[0]?.value ?? 'grey', kind: 'halstuch' }, t)
  }
  function editStage (st: AwardStage | null, track: string) {
    return openDialog('stage', st ? 'Stufe bearbeiten' : 'Neue Stufe',
                      st ? { name: st.name, badge_color: st.badge_color, years: st.years ? String(st.years) : '', track } : { name: '', badge_color: organization.colorItems[0]?.value ?? 'grey', years: '', track }, st)
  }

  // ---- palette
  const previewDark = computed(() => isHex(dialog.data.dark) ? dialog.data.dark : (isHex(dialog.data.light) ? darkVariant(dialog.data.light) : undefined))
  function editColor (c: PaletteColor | null) {
    return openDialog('color', c ? 'Farbe bearbeiten' : 'Neue Farbe',
                      c ? { name: c.name, light: c.light, dark: c.dark } : { name: '', light: '#4CAF50', dark: null }, c)
  }

  const TRACK_KINDS = [{ value: 'halstuch', title: 'Halstuch' }, { value: 'nadel', title: 'Nadel' }]
  function stageSubtitle (st: AwardStage) {
    return [`${organization.trackByKey.get(st.track)?.kind === 'nadel' ? 'Nadel' : 'Abzeichen'}: ${colorName(st.badge_color)}`, st.years ? `nach ${st.years} Jahren` : ''].filter(Boolean).join(' · ')
  }
  const colorName = (value: string) => organization.colors.find(c => c.key === paletteKey(value))?.name ?? value

  /** where a palette color is used */
  function usage (key: string) {
    const value = themeColor(key)
    return roles.value.filter(r => r.color === value).length + organization.kinds.filter(k => k.color === value).length
      + organization.groups.filter(g => g.color === value).length + organization.awardTracks.filter(t => t.color === value).length
      + organization.awardStages.filter(st => st.badge_color === value).length + organization.calendars.filter(c => c.color === value).length
  }
  function usageText (key: string) {
    const n = usage(key)
    return n === 0 ? 'nicht verwendet' : `${n}× verwendet`
  }

  async function removeColor (c: PaletteColor) {
    const n = usage(c.key)
    if (!(await confirm({ title: `Farbe „${c.name}“ löschen`, text: n > 0 ? `Sie wird noch ${n}× verwendet; dort erscheint dann keine Farbe mehr, bis du eine andere wählst.` : undefined }))) {
      return
    }
    const { error } = await supabase.from('organization_colors').delete().eq('organization_id', orgId.value).eq('key', c.key)
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Gelöscht')
    await organization.loadColors()
  }

  async function removeTrack (t: AwardTrack) {
    if (!(await confirm({ title: `„${t.name}“ löschen`, text: 'Mit allen Stufen. Geht nur, solange niemand eine davon bekommen hat.' }))) {
      return
    }
    const { error } = await supabase.from('award_tracks').delete().eq('organization_id', orgId.value).eq('key', t.key)
    if (error) {
      notify.error(error.code === '23503' ? 'Stufen davon wurden schon verliehen.' : describeError(error))
      return
    }
    notify.success('Gelöscht')
    await refresh()
  }

  async function removeStage (st: AwardStage) {
    if (!(await confirm({ title: `Stufe „${st.name}“ löschen` }))) {
      return
    }
    const { error } = await supabase.from('award_stages').delete().eq('organization_id', orgId.value).eq('key', st.key)
    if (error) {
      notify.error(error.code === '23503' ? 'Diese Stufe wurde schon verliehen.' : describeError(error))
      return
    }
    notify.success('Gelöscht')
    await refresh()
  }

  async function saveDialog (): Promise<boolean> {
    const d = dialog.data
    let res
    switch (dialog.kind) {
      case 'role': {
        res = await supabase.from('roles').update({ name: d.name.trim(), color: d.color, permissions: d.permissions as Permission[] }).eq('organization_id', orgId.value).eq('key', dialog.original.key)
        break
      }
      case 'track': {
        res = dialog.isNew
          ? await supabase.from('award_tracks').insert({
            organization_id: orgId.value, key: toKey(d.name, new Set(organization.awardTracks.map(t => t.key))),
            name: d.name.trim(), color: d.color, kind: d.kind, sort: Math.max(0, ...organization.awardTracks.map(t => t.sort)) + 1,
          })
          : await supabase.from('award_tracks').update({ name: d.name.trim(), color: d.color, kind: d.kind }).eq('organization_id', orgId.value).eq('key', dialog.original.key)
        break
      }
      case 'stage': {
        // stages sort within their track: <track position> * 100 + <position>
        const track = organization.awardTracks.findIndex(t => t.key === d.track) + 1
        const siblings = organization.awardStages.filter(st => st.track === d.track)
        res = dialog.isNew
          ? await supabase.from('award_stages').insert({
            organization_id: orgId.value, key: toKey(d.name, new Set(organization.awardStages.map(st => st.key))), track: d.track,
            name: d.name.trim(), badge_color: d.badge_color, years: d.years ? Number(d.years) : null, sort: Math.max(track * 100, ...siblings.map(st => st.sort)) + 1,
          })
          : await supabase.from('award_stages').update({ name: d.name.trim(), badge_color: d.badge_color, years: d.years ? Number(d.years) : null }).eq('organization_id', orgId.value).eq('key', dialog.original.key)
        break
      }
      case 'kind': {
        res = dialog.isNew
          ? await supabase.from('group_kinds').insert({
            organization_id: orgId.value, key: toKey(d.name, new Set(organization.kinds.map(k => k.key))),
            name: d.name.trim(), color: d.color, sort: organization.kinds.length,
          })
          : await supabase.from('group_kinds').update({ name: d.name.trim(), color: d.color }).eq('organization_id', orgId.value).eq('key', dialog.original.key)
        break
      }
      case 'field': {
        const row = { label: d.label.trim(), options: d.type === 'select' ? d.options : [], required: d.required, active: d.active }
        res = dialog.isNew
          ? await supabase.from('field_definitions').insert({
            ...row, organization_id: orgId.value, section: d.section, type: d.type,
            key: toKey(d.label, new Set(organization.fields.filter(f => f.section === d.section).map(f => f.key))),
            sort: fieldsIn(d.section).length,
          })
          : await supabase.from('field_definitions').update(row).eq('organization_id', orgId.value).eq('section', dialog.original.section).eq('key', dialog.original.key)
        break
      }
      case 'color': {
        const row = { name: d.name.trim(), light: d.light.toUpperCase(), dark: d.dark ? d.dark.toUpperCase() : null }
        // keys use dashes (theme color names); toKey compares with underscores
        const keys = new Set(organization.colors.map(c => c.key.replaceAll('-', '_')))
        res = dialog.isNew
          ? await supabase.from('organization_colors').insert({
            ...row, organization_id: orgId.value, key: toKey(d.name, keys).replaceAll('_', '-'),
            sort: Math.max(0, ...organization.colors.map(c => c.sort)) + 1,
          })
          : await supabase.from('organization_colors').update(row).eq('organization_id', orgId.value).eq('key', dialog.original.key)
        break
      }
      case 'calendar': {
        const fields = {
          name: d.name.trim(), color: d.color ?? null, description: d.description ?? '', registration_enabled: d.registration_enabled, in_chronik: d.in_chronik, on_website: d.on_website, visibility: d.visibility,
          google_calendar_id: (d.google_calendar_id ?? '').trim() || null, google_details: d.google_details,
        }
        res = dialog.isNew
          ? await supabase.from('calendars').insert({
            organization_id: orgId.value, key: toKey(d.name, new Set(organization.calendars.map(c => c.key))),
            sort: organization.calendars.length, ...fields,
          }).select('id').single()
          : await supabase.from('calendars').update(fields).eq('id', dialog.original.id)
        if (!res.error) {
          const id = dialog.isNew ? (res.data as { id: string }).id : dialog.original.id
          res = await supabase.from('calendar_groups').delete().eq('calendar_id', id)
          if (!res.error && d.group_ids.length > 0) {
            res = await supabase.from('calendar_groups').insert(d.group_ids.map((group_id: string) => ({ organization_id: orgId.value, calendar_id: id, group_id })))
          }
        }
        break
      }
    }
    if (res?.error) {
      notify.error(describeError(res.error))
      return false
    }
    notify.success('Gespeichert')
    await refresh()
    await load()
    if (dialog.kind === 'calendar') {
      void googleCard.value?.load()
    }
    return true
  }

  async function removeKind (k: GroupKind) {
    if (!(await confirm({ title: `Gruppenart „${k.name}“ löschen` }))) {
      return
    }
    const { error } = await supabase.from('group_kinds').delete().eq('organization_id', orgId.value).eq('key', k.key)
    if (error) {
      notify.error(error.code === '23503' ? 'Es gibt noch Gruppen dieser Art.' : describeError(error))
      return
    }
    notify.success('Gelöscht')
    await refresh()
  }

  async function removeCalendar (c: Calendar) {
    if (!(await confirm({ title: `Kalender „${c.name}“ löschen`, text: 'Die Termine bleiben erhalten, sie gehören dann zu keinem Kalender.' }))) {
      return
    }
    const { error } = await supabase.from('calendars').delete().eq('id', c.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Gelöscht')
    await refresh()
  }

  onMounted(load)
</script>

<style scoped>
.swatches {
  display: flex;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

.swatch {
  display: block;
  width: 22px;
  height: 36px;
}

.preview {
  display: grid;
  grid-template-columns: 1fr 1fr;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

.preview-pane {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 16px;
}

.preview-pane.light { background: #ffffff; color: #000000; }
.preview-pane.dark { background: #121212; color: #ffffff; }

</style>
