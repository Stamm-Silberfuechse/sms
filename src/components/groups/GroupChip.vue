<template>
  <v-chip
    v-if="group"
    :color="organization.groupColor(group)"
    :prepend-icon="leader ? 'mdi-star-outline' : undefined"
    size="small"
    :to="link ? { name: 'groups', query: { gruppe: group.id } } : undefined"
    variant="flat"
    @click.stop
  >
    <template v-if="group.photo_path && !leader" #prepend>
      <GroupAvatar class="mr-1" :name="group.name" :photo-path="group.photo_path" :size="18" />
    </template>

    {{ group.name }}
  </v-chip>
</template>

<script lang="ts" setup>
  import { computed } from 'vue'
  import GroupAvatar from '@/components/groups/GroupAvatar.vue'
  import { useOrganizationStore } from '@/stores/organization'

  const props = withDefaults(defineProps<{ groupId: string, leader?: boolean, link?: boolean }>(), { link: true, leader: false })
  const organization = useOrganizationStore()
  const group = computed(() => organization.groupById.get(props.groupId))
</script>
