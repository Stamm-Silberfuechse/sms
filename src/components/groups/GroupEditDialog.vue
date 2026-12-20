<template>
  <FormDialog
    v-model="open"
    :on-submit="save"
    :submit-text="group ? 'Speichern' : 'Anlegen'"
    :title="group ? 'Gruppe bearbeiten' : 'Neue Gruppe'"
    @open="opened"
  >
    <template #activator="{ props: activator }">
      <slot name="activator" :props="activator" />
    </template>

    <div class="form-grid">
      <v-text-field
        v-model="draft.name"
        :autofocus="autofocus"
        class="full"
        label="Name"
        :rules="[(v: string) => !!v?.trim() || 'Bitte ausfüllen']"
      />

      <v-select
        v-model="draft.kind"
        clearable
        item-title="name"
        item-value="key"
        :items="organization.kinds"
        label="Art"
      />

      <ColorField v-model="draft.color" clearable hint="Leer: Farbe der Art" label="Eigene Farbe" />

      <GroupSelect
        v-model="draft.parent_id"
        class="full"
        clearable
        :items="parentOptions"
        label="Gehört zu"
        :multiple="false"
      />

      <GroupPictureField
        v-model="photo"
        class="full"
        :current="group?.photo_path"
        hint="Klein und quadratisch, z. B. für Listen und Gruppenbaum. Es wird die Mitte des Bildes genommen."
        label="Profilbild"
        shape="square"
      />

      <GroupPictureField
        v-model="banner"
        class="full"
        :current="group?.banner_path"
        hint="Breites Bild oben auf der Seite der Gruppe (am besten im Format 3:1)."
        label="Gruppenbild"
        shape="wide"
      />

      <v-expansion-panels class="full" data-test="group-website" variant="accordion">
        <v-expansion-panel>
          <v-expansion-panel-title>
            <v-icon class="mr-2" icon="mdi-web" size="small" />
            Website
            <v-chip
              v-if="site.visible"
              class="ml-2"
              color="primary"
              size="x-small"
              variant="tonal"
            >wird gezeigt</v-chip>
          </v-expansion-panel-title>

          <v-expansion-panel-text>
            <p class="text-body-small text-medium-emphasis mb-3">
              Was die öffentliche Website über die Gruppe zeigt. Namen der Leitung (und der Mitglieder, falls eingeschaltet) erscheinen nur,
              wenn die Person in Mein Konto zugestimmt hat.
            </p>

            <v-switch v-model="site.visible" data-test="group-website-visible" hide-details label="Auf der Website zeigen" />

            <template v-if="site.visible">
              <v-switch v-model="site.former" hide-details label="Ehemalige Gruppe" />

              <v-switch v-model="site.show_members" hide-details label="Mitglieder nennen (z. B. bei Roverrunden)" />

              <div class="form-grid mt-3">
                <v-text-field
                  v-model="site.meeting"
                  counter="200"
                  data-test="group-website-meeting"
                  label="Gruppenstunde"
                  placeholder="Montag, 17:00–18:30"
                />

                <v-text-field v-model="site.audience" counter="200" label="Alter / für wen" placeholder="Mädchen, 10–13 Jahre" />

                <v-text-field v-model="site.founded" counter="100" label="Gegründet" placeholder="Mai 2022" />

                <v-textarea
                  v-model="site.description"
                  auto-grow
                  class="full"
                  counter="4000"
                  label="Beschreibung"
                  rows="3"
                />
              </div>
            </template>
          </v-expansion-panel-text>
        </v-expansion-panel>
      </v-expansion-panels>
    </div>
  </FormDialog>
</template>

<script lang="ts" setup>
  import type { Group } from '@/types/db'
  import { computed, ref } from 'vue'
  import ColorField from '@/components/ColorField.vue'
  import FormDialog from '@/components/FormDialog.vue'
  import GroupPictureField, { type PictureChoice } from '@/components/groups/GroupPictureField.vue'
  import GroupSelect from '@/components/groups/GroupSelect.vue'
  import { useDraft } from '@/composables/draft'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { autofocus } from '@/utils/device'
  import { AVATAR_SIZE, AVATAR_SMALL, centerSquare, resizeImage, variantPath } from '@/utils/images'

  const props = defineProps<{
    /** the group to edit; without it a new group is created */
    group?: Group
    /** parent for a new group */
    parentId?: string | null
  }>()
  const emit = defineEmits<{ saved: [id: string] }>()

  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notify = useNotify()
  const open = ref(false)
  const { draft, reset } = useDraft(open, () => props.group, g => g
    ? { name: g.name, kind: g.kind, color: g.color, parent_id: g.parent_id }
    : { name: '', kind: null as string | null, color: null as string | null, parent_id: props.parentId ?? null })

  // a group can't be moved below itself
  const parentOptions = computed(() => {
    if (!props.group) {
      return organization.flatGroups
    }
    const own = new Set<string>([props.group.id])
    for (const g of organization.flatGroups) {
      if (g.parent_id && own.has(g.parent_id)) {
        own.add(g.id)
      }
    }
    return organization.flatGroups.filter(g => !own.has(g.id))
  })

  // the pictures chosen in the dialog; they are stored when it is saved
  const none = (): PictureChoice => ({ file: null, removed: false })
  const photo = ref<PictureChoice>(none())
  const banner = ref<PictureChoice>(none())

  // what the website shows (#275), its own table; loaded when the dialog opens, stored after the group
  const blankSite = () => ({ visible: false, former: false, show_members: false, description: '', meeting: '', audience: '', founded: '' })
  const site = ref(blankSite())

  async function opened () {
    reset()
    photo.value = none()
    banner.value = none()
    site.value = blankSite()
    if (props.group) {
      const { data } = await supabase.from('group_website').select('visible, former, show_members, description, meeting, audience, founded').eq('group_id', props.group.id).maybeSingle()
      if (data) {
        site.value = data
      }
    }
  }

  async function storeSite (groupId: string) {
    const trim = (v: string) => v.trim()
    const v = site.value
    const { error } = await supabase.from('group_website').upsert({
      organization_id: session.org!.id, group_id: groupId, visible: v.visible, former: v.former, show_members: v.show_members,
      description: trim(v.description), meeting: trim(v.meeting), audience: trim(v.audience), founded: trim(v.founded),
    })
    if (error) {
      throw error
    }
  }

  const BANNER_WIDTH = 1600

  async function store (groupId: string, original: Blob, small: Blob | null): Promise<string> {
    const path = `${session.org!.id}/groups/${groupId}/${crypto.randomUUID()}.jpg`
    const files: Array<[string, Blob]> = [[path, original]]
    if (small) {
      files.push([variantPath(path, 'sm'), small])
    }
    for (const [name, file] of files) {
      const up = await supabase.storage.from('avatars').upload(name, file, { contentType: 'image/jpeg' })
      if (up.error) {
        await supabase.storage.from('avatars').remove(files.map(f => f[0]))
        throw up.error
      }
    }
    return path
  }

  const withCopy = (path: string | null | undefined) => path ? [path, variantPath(path, 'sm')] : []

  async function save (): Promise<boolean> {
    const row = { ...draft.value, name: draft.value.name.trim() }
    const { data, error } = props.group
      ? await supabase.from('groups').update(row).eq('id', props.group.id).select('id').single()
      : await supabase.from('groups').insert({ ...row, organization_id: session.org!.id }).select('id').single()
    if (error) {
      notify.error(describeError(error))
      return false
    }
    // the pictures: new files first, the row after them, the replaced files last
    const old = props.group
    const changes: { photo_path?: string | null, banner_path?: string | null } = {}
    const stale: string[] = []
    try {
      await storeSite(data.id)
      if (photo.value.file) {
        changes.photo_path = await store(data.id, await centerSquare(photo.value.file, AVATAR_SIZE), await centerSquare(photo.value.file, AVATAR_SMALL, 0.8))
      } else if (photo.value.removed) {
        changes.photo_path = null
      }
      if (banner.value.file) {
        changes.banner_path = await store(data.id, await resizeImage(banner.value.file, BANNER_WIDTH), null)
      } else if (banner.value.removed) {
        changes.banner_path = null
      }
      if (Object.keys(changes).length > 0) {
        const upd = await supabase.from('groups').update(changes).eq('id', data.id)
        if (upd.error) {
          await supabase.storage.from('avatars').remove([...withCopy(changes.photo_path), ...withCopy(changes.banner_path)])
          throw upd.error
        }
        if ('photo_path' in changes) {
          stale.push(...withCopy(old?.photo_path))
        }
        if ('banner_path' in changes) {
          stale.push(...withCopy(old?.banner_path))
        }
        if (stale.length > 0) {
          await supabase.storage.from('avatars').remove(stale)
        }
      }
    } catch (error) {
      notify.error(describeError(error as { code?: string, message?: string }))
      await organization.loadGroups()
      return false
    }
    await organization.loadGroups()
    notify.success(props.group ? 'Gruppe gespeichert' : `Gruppe „${row.name}“ angelegt`)
    emit('saved', data.id)
    return true
  }
</script>
