<template>
  <v-container max-width="1400">
    <PageTitle title="Gruppen">
      <GroupEditDialog v-if="session.can('groups.write')" :parent-id="selected?.id" @saved="select">
        <template #activator="{ props }">
          <v-btn v-bind="props" color="primary" prepend-icon="mdi-plus">Anlegen</v-btn>
        </template>
      </GroupEditDialog>
    </PageTitle>

    <PeopleTabs />

    <v-row>
      <v-col cols="12" md="4">
        <v-card variant="flat">
          <v-treeview
            v-model:activated="activated"
            activatable
            color="primary"
            indent-lines
            item-title="name"
            item-value="id"
            :items="treeItems"
            mandatory
            no-data-text="Noch keine Gruppen."
            open-all
          >
            <template #prepend="{ item }">
              <GroupAvatar :color="organization.groupColor(item)" :name="item.name" :photo-path="item.photo_path" :size="24" />
            </template>
          </v-treeview>
        </v-card>
      </v-col>

      <v-col cols="12" md="8">
        <v-card v-if="selected" variant="flat">
          <GroupBanner v-if="selected.banner_path" :name="selected.name" :path="selected.banner_path" />

          <v-card-item>
            <template v-if="selected.photo_path" #prepend>
              <GroupAvatar :name="selected.name" :photo-path="selected.photo_path" :size="48" />
            </template>

            <v-card-title class="font-Quicksand font-weight-bold">{{ selected.name }}</v-card-title>

            <v-card-subtitle>
              {{ selected.kind ? organization.kindByKey.get(selected.kind)?.name : 'Gruppe' }}
              <span v-if="parent"> in {{ parent.name }}</span>
            </v-card-subtitle>

            <template v-if="session.can('groups.write')" #append>
              <GroupEditDialog :group="selected">
                <template #activator="{ props }">
                  <v-btn
                    aria-label="Gruppe bearbeiten"
                    v-bind="props"
                    color="primary"
                    icon="mdi-pencil-outline"
                    size="small"
                    variant="text"
                  />
                </template>
              </GroupEditDialog>

              <v-btn
                aria-label="Gruppe löschen"
                icon="mdi-delete-outline"
                size="small"
                variant="text"
                @click="removeGroup"
              />
            </template>
          </v-card-item>

          <div v-if="calendarsOfSelected.length > 0" class="d-flex flex-wrap align-center ga-2 px-4 pb-2">
            <span class="text-body-medium text-medium-emphasis">Kalender:</span>

            <v-chip
              v-for="c in calendarsOfSelected"
              :key="c.id"
              prepend-icon="mdi-calendar-outline"
              size="small"
              :to="{ name: 'calendar', query: { kalender: c.id } }"
              variant="outlined"
            >{{ c.name }}</v-chip>
          </div>

          <v-card-text v-if="!canSeeMembers" class="text-medium-emphasis">
            Wer in dieser Gruppe ist, sehen ihre Leitung und die Mitgliederverwaltung.
          </v-card-text>

          <template v-else>
            <div class="d-flex flex-wrap align-center ga-2 px-4">
              <span class="text-title-small text-medium-emphasis">{{ members.length }} {{ members.length === 1 ? 'Person' : 'Personen' }}</span>

              <v-switch
                v-if="hasSubgroups"
                v-model="withSubgroups"
                class="ml-2"
                density="compact"
                hide-details
                label="mit Untergruppen"
              />

              <v-spacer />

              <v-btn
                v-if="canManage"
                color="primary"
                prepend-icon="mdi-account-plus-outline"
                variant="text"
                @click="openAdd"
              >
                Hinzufügen
              </v-btn>
            </div>

            <v-list lines="two">
              <template v-for="section in sections" :key="section.title">
                <v-list-subheader v-if="section.title">{{ section.title }} ({{ section.items.length }})</v-list-subheader>

                <v-list-item
                  v-for="m in section.items"
                  :key="`${m.group_id}-${m.person.id}`"
                  :subtitle="subtitle(m)"
                  :title="`${m.person.first_name} ${m.person.last_name}`"
                  :to="{ name: 'member', params: { id: m.person.id } }"
                >
                  <template #prepend>
                    <PersonAvatar
                      class="mr-3"
                      :color="m.function === 'leader' ? 'primary' : 'grey'"
                      :first-name="m.person.first_name"
                      :last-name="m.person.last_name"
                      :photo-path="m.person.photo_path"
                    />
                  </template>

                  <template v-if="canManage" #append>
                    <v-tooltip v-if="session.can('groups.write') && m.group_id === selected.id" location="top" :text="m.function === 'leader' ? 'Leitung entziehen' : 'Zur Leitung machen'">
                      <template #activator="{ props }">
                        <v-chip
                          v-bind="props"
                          class="mr-2"
                          :color="m.function === 'leader' ? 'primary' : undefined"
                          data-test="function"
                          :prepend-icon="m.function === 'leader' ? 'mdi-star' : 'mdi-star-outline'"
                          size="small"
                          :variant="m.function === 'leader' ? 'flat' : 'outlined'"
                          @click.prevent="toggleLeader(m)"
                        >{{ m.function === 'leader' ? 'Leitung' : 'Mitglied' }}</v-chip>
                      </template>
                    </v-tooltip>

                    <v-tooltip v-if="m.group_id === selected.id" location="top" text="Aus der Gruppe nehmen">
                      <template #activator="{ props }">
                        <v-btn
                          aria-label="Aus der Gruppe nehmen"
                          data-no-tooltip
                          v-bind="props"
                          icon="mdi-account-remove-outline"
                          size="small"
                          variant="text"
                          @click.prevent="removeMember(m)"
                        />
                      </template>
                    </v-tooltip>
                  </template>
                </v-list-item>
              </template>
            </v-list>

            <v-card-text v-if="!loadingMembers && members.length === 0" class="text-medium-emphasis">
              Noch niemand in dieser Gruppe.
            </v-card-text>
          </template>
        </v-card>
      </v-col>
    </v-row>

    <FormDialog v-model="addDialog" :on-submit="addMember" submit-text="Hinzufügen" :title="`Person zu „${selected?.name}“ hinzufügen`">
      <v-autocomplete
        v-model="addPersonId"
        :autofocus="autofocus"
        :item-title="(p: Candidate) => `${p.last_name}, ${p.first_name}`"
        item-value="id"
        :items="candidates"
        label="Person"
        :loading="loadingCandidates"
        no-data-text="Niemand gefunden."
        :rules="[(v: string | null) => !!v || 'Bitte eine Person wählen']"
      />

      <v-checkbox
        v-if="session.can('groups.write')"
        v-model="addAsLeader"
        density="compact"
        hide-details
        label="als Leitung"
      />
    </FormDialog>
  </v-container>
</template>

<script lang="ts" setup>
  import type { GroupFunction, Person } from '@/types/db'
  import { computed, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import FormDialog from '@/components/FormDialog.vue'
  import GroupAvatar from '@/components/groups/GroupAvatar.vue'
  import GroupBanner from '@/components/groups/GroupBanner.vue'
  import GroupEditDialog from '@/components/groups/GroupEditDialog.vue'
  import PersonAvatar from '@/components/members/PersonAvatar.vue'
  import PageTitle from '@/components/PageTitle.vue'
  import PeopleTabs from '@/components/PeopleTabs.vue'
  import { confirm } from '@/composables/confirm'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { type GroupNode, useOrganizationStore } from '@/stores/organization'
  import { useSessionStore } from '@/stores/session'
  import { autofocus } from '@/utils/device'
  import { age } from '@/utils/format'
  import { variantPath } from '@/utils/images'

  type Candidate = Pick<Person, 'id' | 'first_name' | 'last_name'>
  type TreeItem = Omit<GroupNode, 'children'> & { children?: TreeItem[] }
  interface Member {
    group_id: string
    function: GroupFunction
    person: Pick<Person, 'id' | 'first_name' | 'last_name' | 'birthday' | 'photo_path'>
  }

  const session = useSessionStore()
  const organization = useOrganizationStore()
  const notify = useNotify()

  // start with a group the login leads, else the top group
  // (or the group named in the link: ?gruppe=<id>, which also keeps the choice over a reload)
  const route = useRoute()
  const router = useRouter()
  function fromLink () {
    const id = String(route.query.gruppe ?? '')
    return organization.groupById.has(id) ? id : undefined
  }
  const activated = ref<string[]>([fromLink() ?? [...session.ledGroups][0] ?? organization.tree[0]?.id].filter(Boolean) as string[])
  watch(() => route.query.gruppe, () => {
    const id = fromLink()
    if (id && id !== activated.value[0]) {
      activated.value = [id]
    }
  })
  watch(activated, ids => {
    if (ids[0] && ids[0] !== route.query.gruppe) {
      router.replace({ query: { ...route.query, gruppe: ids[0] } })
    }
  })
  const selected = computed(() => organization.groupById.get(activated.value[0] ?? ''))
  const calendarsOfSelected = computed(() => selected.value ? organization.calendarsOfGroup(selected.value.id) : [])
  const parent = computed(() => organization.groupById.get(selected.value?.parent_id ?? ''))
  const leadsSelected = computed(() => !!selected.value && session.ledGroups.has(selected.value.id))
  const canSeeMembers = computed(() => session.can('persons.read') || session.can('groups.read') || leadsSelected.value)
  const canManage = computed(() => session.can('groups.write') || leadsSelected.value)

  // groups without subgroups are leaves (no expand arrow)
  function toItems (nodes: GroupNode[]): TreeItem[] {
    return nodes.map(n => ({
      ...n, children: n.children.length > 0 ? toItems(n.children) : undefined,
    }))
  }
  const treeItems = computed(() => toItems(organization.tree))

  const members = ref<Member[]>([])
  const withSubgroups = ref(true)
  // the selected group and all groups below it
  const descendantIds = computed(() => {
    const ids: string[] = []
    const walk = (id: string) => {
      ids.push(id)
      for (const g of organization.groups.filter(x => x.parent_id === id)) {
        walk(g.id)
      }
    }
    if (selected.value) {
      walk(selected.value.id)
    }
    return ids
  })
  const hasSubgroups = computed(() => descendantIds.value.length > 1)

  function subtitle (m: Member): string {
    const own = m.group_id === selected.value?.id
    return [
      m.function === 'leader' ? 'Leitung' : (m.person.birthday ? `${age(m.person.birthday)} Jahre` : ''),
      own ? '' : organization.groupById.get(m.group_id)?.name,
    ].filter(Boolean).join(' · ')
  }
  // the leaders of the selected group on top under their own heading, then everybody else (subgroups in tree order)
  const sections = computed(() => {
    const leaders = members.value.filter(m => m.function === 'leader' && m.group_id === selected.value?.id)
    const others = members.value.filter(m => !leaders.includes(m))
    return leaders.length > 0
      ? [{ title: 'Leitung', items: leaders }, { title: 'Mitglieder', items: others }]
      : [{ title: '', items: others }]
  })
  const loadingMembers = ref(false)
  const addDialog = ref(false)
  const addPersonId = ref<string | null>(null)
  const addAsLeader = ref(false)
  const candidates = ref<Candidate[]>([])
  const loadingCandidates = ref(false)

  function select (id: string) {
    activated.value = [id]
  }

  async function loadMembers () {
    if (!selected.value || !canSeeMembers.value) {
      members.value = []
      return
    }
    loadingMembers.value = true
    const ids = withSubgroups.value ? descendantIds.value : [selected.value.id]
    const { data, error } = await supabase.from('group_memberships')
      .select('group_id, function, person:persons(id, first_name, last_name, birthday, photo_path)')
      .in('group_id', ids)
    loadingMembers.value = false
    if (error) {
      notify.error(describeError(error))
      return
    }
    // own group first (leaders on top), then the subgroups in tree order
    const order = new Map(descendantIds.value.map((id, i) => [id, i]))
    members.value = (data as unknown as Member[]).filter(m => m.person).toSorted((a, b) => (order.get(a.group_id)! - order.get(b.group_id)!)
      || (a.function === 'leader' ? 0 : 1) - (b.function === 'leader' ? 0 : 1)
      || a.person.last_name.localeCompare(b.person.last_name, 'de'))
  }

  watch([() => selected.value?.id, withSubgroups], loadMembers, { immediate: true })

  async function openAdd () {
    addPersonId.value = null
    addAsLeader.value = false
    addDialog.value = true
    loadingCandidates.value = true
    const { data } = await supabase.from('persons').select('id, first_name, last_name').eq('organization_id', session.org!.id).neq('status', 'former').order('last_name')
    loadingCandidates.value = false
    const inGroup = new Set(members.value.filter(m => m.group_id === selected.value!.id).map(m => m.person.id))
    candidates.value = ((data ?? []) as Candidate[]).filter(p => !inGroup.has(p.id))
  }

  async function addMember (): Promise<boolean> {
    const { error } = await supabase.from('group_memberships').insert({
      organization_id: session.org!.id, group_id: selected.value!.id, person_id: addPersonId.value,
      function: addAsLeader.value ? 'leader' : 'member',
    })
    if (error) {
      notify.error(describeError(error))
      return false
    }
    notify.success('Hinzugefügt')
    await loadMembers()
    return true
  }

  async function toggleLeader (m: Member) {
    const next: GroupFunction = m.function === 'leader' ? 'member' : 'leader'
    const { error } = await supabase.from('group_memberships').update({ function: next }).eq('group_id', selected.value!.id).eq('person_id', m.person.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success(next === 'leader' ? `${m.person.first_name} leitet jetzt mit` : `${m.person.first_name} leitet nicht mehr`)
    await loadMembers()
  }

  async function removeMember (m: Member) {
    if (!(await confirm({
      title: `${m.person.first_name} ${m.person.last_name} aus „${selected.value!.name}“ nehmen`,
      action: 'Entfernen',
    }))) {
      return
    }
    const { error } = await supabase.from('group_memberships').delete().eq('group_id', selected.value!.id).eq('person_id', m.person.id)
    if (error) {
      notify.error(describeError(error))
      return
    }
    notify.success('Entfernt')
    await loadMembers()
  }

  async function removeGroup () {
    const group = selected.value!
    if (!(await confirm({ title: `Gruppe „${group.name}“ löschen`, text: 'Die Mitglieder bleiben erhalten, nur ihre Zuordnung zu dieser Gruppe entfällt.' }))) {
      return
    }
    const { error } = await supabase.from('groups').delete().eq('id', group.id)
    if (error) {
      notify.error(error.code === '23503' ? 'Die Gruppe hat noch Untergruppen. Lösche oder verschiebe sie zuerst.' : describeError(error))
      return
    }
    // its pictures go with it
    const files = [group.photo_path, group.banner_path].filter(Boolean).flatMap(p => [p!, variantPath(p!, 'sm')])
    if (files.length > 0) {
      await supabase.storage.from('avatars').remove(files)
    }
    await organization.loadGroups()
    notify.success(`Gruppe „${group.name}“ gelöscht`)
    activated.value = group.parent_id ? [group.parent_id] : []
  }
</script>
