<template>
  <v-card v-if="rows.length > 0" variant="flat">
    <v-card-item :title="`Fotos mit ${personName} (${rows.length})`">
      <template #append>
        <v-btn
          append-icon="mdi-arrow-right"
          size="small"
          :to="{ name: 'member-photos', params: { id: personId } }"
          variant="text"
        >
          Alle anzeigen
        </v-btn>
      </template>
    </v-card-item>

    <v-card-text class="pt-0">
      <v-alert
        class="mb-3"
        :color="consent ? 'success' : 'warning'"
        density="compact"
        :icon="consent ? 'mdi-camera-account' : 'mdi-camera-off-outline'"
        variant="tonal"
      >
        <template v-if="consent">
          Fotoerlaubnis erteilt: Fotos mit {{ personName }} dürfen veröffentlicht werden ({{ publicCount }} sind öffentlich).
        </template>

        <template v-else>
          Keine Fotoerlaubnis: Fotos, auf denen {{ personName }} markiert ist, bleiben privat – nur Mitglieder sehen sie.
        </template>
      </v-alert>

      <div class="thumbs">
        <router-link
          v-for="r in shown"
          :key="r.photo.id"
          class="thumb"
          :title="`${r.photo.gallery?.title ?? ''} · ${TONES[toneOf(r)].label}`"
          :to="{ name: 'gallery', params: { id: r.photo.gallery_id }, query: { foto: r.photo.id } }"
        >
          <img alt="" loading="lazy" :src="urls[r.photo.thumbnail_path]">
          <v-icon class="thumb__badge" :color="TONES[toneOf(r)].color" :icon="TONES[toneOf(r)].icon" size="16" />
        </router-link>
      </div>

      <v-btn
        v-if="rows.length > LIMIT"
        class="mt-2"
        size="small"
        variant="text"
        @click="all = !all"
      >
        {{ all ? 'Weniger' : `Alle ${rows.length} zeigen` }}
      </v-btn>
    </v-card-text>
  </v-card>
</template>

<script lang="ts" setup>
  // Photos a member is tagged on (seen by their family and by those who tag), and what their photo
  // consent means for them: with it they can be published, without it they stay private.
  import type { Gallery, GalleryPhoto } from '@/types/db'
  import { computed, onMounted, ref } from 'vue'
  import { supabase } from '@/plugins/supabase'
  import { publicState, TONES } from '@/utils/photoPublic'
  import { signedUrls } from '@/utils/storage'

  type Row = { photo: GalleryPhoto & { gallery: Pick<Gallery, 'title' | 'published'> | null } }

  const props = defineProps<{ personId: string, personName: string, consent: boolean }>()

  const LIMIT = 12
  const rows = ref<Row[]>([])
  const urls = ref<Record<string, string>>({})
  const all = ref(false)

  const shown = computed(() => all.value ? rows.value : rows.value.slice(0, LIMIT))
  const toneOf = (r: Row) => publicState(r.photo, !!r.photo.gallery?.published, null, new Map()).tone
  const publicCount = computed(() => rows.value.filter(r => toneOf(r) === 'public').length)

  onMounted(async () => {
    const { data } = await supabase.from('photo_faces')
      .select('photo:gallery_photos(*, gallery:galleries(title, published))')
      .eq('person_id', props.personId)
      .eq('confirmed', true)
    rows.value = ((data ?? []) as unknown as Row[]).filter(r => r.photo && r.photo.review !== 'blocked').toSorted((a, b) => (b.photo.taken_at ?? b.photo.created_at).localeCompare(a.photo.taken_at ?? a.photo.created_at))
    urls.value = await signedUrls('gallery', rows.value.map(r => r.photo.thumbnail_path))
  })
</script>

<style scoped>
.thumbs {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
  gap: 4px;
}

.thumb {
  position: relative;
  aspect-ratio: 1;
  border-radius: 4px;
  overflow: hidden;
  background: rgb(var(--v-theme-surface-light));
}

.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.thumb__badge {
  position: absolute;
  right: 3px;
  bottom: 3px;
  background: rgb(255 255 255 / 0.9);
  border-radius: 50%;
  padding: 2px;
}
</style>
