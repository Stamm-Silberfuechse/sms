<template>
  <div>
    <v-card v-if="family.length === 0" class="pa-6 text-center text-medium-emphasis" variant="flat">
      Mit deinem Login ist noch keine Person verknüpft.
    </v-card>

    <template v-else>
      <v-tabs
        v-if="family.length > 1"
        v-model="selected"
        class="mb-4"
        color="primary"
        show-arrows
      >
        <v-tab v-for="p in family" :key="p.id" :value="p.id">
          <PersonAvatar
            class="mr-2"
            :first-name="p.first_name"
            :last-name="p.last_name"
            :photo-path="p.photo_path"
            :size="24"
          />
          {{ p.self ? 'Ich' : p.first_name }}
        </v-tab>
      </v-tabs>

      <v-row v-if="person" :key="person.id">
        <v-col cols="12" md="5">
          <v-card class="mb-4" variant="flat">
            <v-card-text class="d-flex align-center ga-4">
              <PersonAvatar :first-name="person.first_name" :last-name="person.last_name" :photo-path="person.photo_path" :size="56" />

              <div class="flex-grow-1">
                <div class="text-title-large font-Quicksand font-weight-bold">{{ person.first_name }} {{ person.last_name }}</div>
                <router-link class="text-primary text-body-medium" :to="{ name: 'member', params: { id: person.id } }">Alle Daten</router-link>

                <router-link
                  v-if="photoCount > 0"
                  class="text-primary text-body-medium ml-3"
                  :to="{ name: 'member-photos', params: { id: person.id } }"
                >
                  Fotos ({{ photoCount }})
                </router-link>
              </div>
            </v-card-text>
          </v-card>

          <PersonAwards :can-award="false" :organization-id="person.organization_id" :person-id="person.id" :person-name="person.first_name" />
        </v-col>

        <v-col cols="12" md="7">
          <PersonHistory :limit="40" :person-id="person.id" title="Was bisher war" />
        </v-col>
      </v-row>
    </template>
  </div>
</template>

<script lang="ts" setup>
  // A member's own way through the group (and their children's), shown under Mein Konto: Halstücher, events taken part in,
  // groups, households. Everything else about the person is on their member page.
  import { computed, ref, watch } from 'vue'
  import PersonAwards from '@/components/awards/PersonAwards.vue'
  import PersonAvatar from '@/components/members/PersonAvatar.vue'
  import PersonHistory from '@/components/members/PersonHistory.vue'
  import { supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'

  const session = useSessionStore()
  const family = computed(() => session.actors.filter(p => p.organization_id === session.org?.id))
  const selected = defineModel<string | null>('selected', { default: null })
  const person = computed(() => family.value.find(p => p.id === selected.value) ?? family.value[0] ?? null)

  // photos the person is tagged on (the family sees these tags)
  const photoCount = ref(0)
  watch(person, async p => {
    photoCount.value = 0
    if (p) {
      const { count } = await supabase.from('photo_faces').select('id', { count: 'exact', head: true }).eq('person_id', p.id).eq('confirmed', true)
      photoCount.value = count ?? 0
    }
  }, { immediate: true })

  watch(family, list => {
    if (!list.some(p => p.id === selected.value)) {
      selected.value = list[0]?.id ?? null
    }
  }, { immediate: true })
</script>
