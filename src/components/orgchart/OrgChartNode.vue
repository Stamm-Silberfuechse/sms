<template>
  <li class="org-node">
    <v-card class="org-card" data-test="org-node" variant="flat">
      <div class="d-flex align-center ga-2 px-3 pt-3 pb-1">
        <GroupAvatar
          v-if="node.group"
          :color="organization.groupColor(node.group)"
          :name="node.name"
          :photo-path="node.group.photo_path"
          :size="28"
        />

        <router-link
          v-if="node.group"
          class="org-name font-Quicksand font-weight-bold text-primary"
          :to="{ name: 'groups', query: { gruppe: node.group.id } }"
        >{{ node.name }}</router-link>

        <span v-else class="org-name font-Quicksand font-weight-bold text-primary">{{ node.name }}</span>
      </div>

      <v-list v-if="node.entries.length > 0" class="py-0" density="compact" :lines="false">
        <v-list-item
          v-for="e in node.entries"
          :key="e.office?.id ?? `leader-${e.person.person_id}`"
          data-test="org-entry"
          min-height="44"
        >
          <template #prepend>
            <PersonAvatar
              class="mr-2"
              :first-name="e.person.first_name"
              :last-name="e.person.last_name"
              :photo-path="e.person.photo_path"
              :size="32"
            />
          </template>

          <v-list-item-title class="text-body-medium">{{ fullName(e.person) }}</v-list-item-title>
          <v-list-item-subtitle>{{ e.title }}</v-list-item-subtitle>

          <template v-if="editable && e.office" #append>
            <v-btn
              aria-label="Amt bearbeiten"
              icon="mdi-pencil-outline"
              size="x-small"
              variant="text"
              @click="emit('edit', e.office)"
            />
          </template>
        </v-list-item>
      </v-list>

      <div v-if="editable" class="px-2 pb-2">
        <v-btn
          color="primary"
          data-test="add-office"
          prepend-icon="mdi-plus"
          size="small"
          variant="text"
          @click="emit('add', node.group?.id ?? null)"
        >Amt</v-btn>
      </div>

      <div v-else-if="node.entries.length === 0" class="pb-2" />
    </v-card>

    <ul v-if="node.children.length > 0">
      <OrgChartNode
        v-for="c in node.children"
        :key="c.group?.id ?? c.name"
        :editable="editable"
        :node="c"
        @add="emit('add', $event)"
        @edit="emit('edit', $event)"
      />
    </ul>
  </li>
</template>

<script lang="ts" setup>
  import type { ChartNode, OfficeRow } from '@/utils/orgchart'
  import GroupAvatar from '@/components/groups/GroupAvatar.vue'
  import PersonAvatar from '@/components/members/PersonAvatar.vue'
  import { useOrganizationStore } from '@/stores/organization'
  import { fullName } from '@/utils/format'

  defineProps<{ node: ChartNode, editable?: boolean }>()
  const emit = defineEmits<{ add: [groupId: string | null], edit: [office: OfficeRow] }>()

  const organization = useOrganizationStore()
</script>

<style scoped>
.org-card {
  display: inline-block;
  min-width: 190px;
  max-width: 260px;
  text-align: left;
  border: 1px solid rgb(var(--v-border-color), var(--v-border-opacity));
}

.org-name {
  text-decoration: none;
  overflow-wrap: anywhere;
}

.org-node {
  position: relative;
  list-style: none;
  text-align: center;
  padding: 24px 8px 0;
}

/* connectors: a line up from every box, a bar over its siblings, a line down from the parent */
.org-node::before,
.org-node::after {
  content: '';
  position: absolute;
  top: 0;
  right: 50%;
  width: 50%;
  height: 24px;
  border-top: 2px solid var(--org-line);
}

.org-node::after {
  right: auto;
  left: 50%;
  border-left: 2px solid var(--org-line);
}

.org-node:only-child::before,
.org-node:only-child::after {
  display: none;
}

.org-node:only-child {
  padding-top: 0;
}

.org-node:first-child::before,
.org-node:last-child::after {
  border: 0 none;
}

.org-node:last-child::before {
  border-right: 2px solid var(--org-line);
}

ul {
  position: relative;
  display: flex;
  justify-content: center;
  margin: 0;
  padding: 24px 0 0;
}

ul::before {
  content: '';
  position: absolute;
  top: 0;
  left: 50%;
  height: 24px;
  border-left: 2px solid var(--org-line);
}

/* narrow screens: an indented list instead of a wide tree */
@media (max-width: 959px) {
  .org-node,
  .org-node:only-child {
    padding: 8px 0 0;
    text-align: left;
  }

  .org-node::before,
  .org-node::after,
  ul::before {
    display: none;
  }

  .org-card {
    display: block;
    max-width: none;
  }

  ul {
    display: block;
    margin-inline-start: 12px;
    padding: 0 0 0 12px;
    border-inline-start: 2px solid var(--org-line);
  }
}
</style>
