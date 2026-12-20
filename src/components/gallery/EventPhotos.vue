<template>
  <v-card variant="flat">
    <v-card-item>
      <v-card-title>Fotos</v-card-title>
      <v-card-subtitle v-if="count > 0">{{ count }} {{ count === 1 ? 'Foto' : 'Fotos' }}</v-card-subtitle>

      <template #append>
        <PhotoUploadButton
          v-if="canUpload(session)"
          :resolve-gallery="ensureGallery"
          variant="tonal"
          @uploaded="load"
        />
      </template>
    </v-card-item>

    <v-card-text v-if="loading">
      <v-skeleton-loader type="image" />
    </v-card-text>

    <v-card-text v-else-if="photos.length === 0" class="text-medium-emphasis">
      Noch keine Fotos.<span v-if="canUpload(session)"> Lade die ersten hoch!</span>
    </v-card-text>

    <template v-else>
      <v-card-text>
        <PhotoGrid :photos="photos" :tile="120" :urls="urls" @open="i => { index = i; lightbox = true }" />
      </v-card-text>

      <v-card-actions v-if="gallery">
        <v-spacer />

        <v-btn append-icon="mdi-arrow-right" :to="{ name: 'gallery', params: { id: gallery.id } }" variant="text">
          {{ count > photos.length ? `Alle ${count} Fotos` : 'Zur Galerie' }}
        </v-btn>
      </v-card-actions>
    </template>

    <PhotoLightbox
      v-model="lightbox"
      v-model:index="index"
      info
      :photos="photos"
      :urls="urls"
      @changed="load"
      @need="more"
    />
  </v-card>
</template>

<script lang="ts" setup>
  import type { Event, Gallery, GalleryPhoto } from '@/types/db'
  import { onMounted, ref } from 'vue'
  import PhotoGrid from '@/components/gallery/PhotoGrid.vue'
  import PhotoLightbox from '@/components/gallery/PhotoLightbox.vue'
  import PhotoUploadButton from '@/components/gallery/PhotoUploadButton.vue'
  import { supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { canUpload, galleryForEvent } from '@/utils/gallery'
  import { signedUrls } from '@/utils/storage'

  const PREVIEW = 12
  const props = defineProps<{ event: Pick<Event, 'id' | 'title' | 'organization_id'> }>()

  const session = useSessionStore()
  const gallery = ref<Gallery | null>(null)
  const photos = ref<GalleryPhoto[]>([])
  const count = ref(0)
  const urls = ref<Record<string, string>>({})
  const loading = ref(true)
  const lightbox = ref(false)
  const index = ref(0)

  async function ensureGallery () {
    gallery.value ??= await galleryForEvent(props.event.organization_id, props.event)
    return gallery.value
  }

  async function load () {
    const g = await supabase.from('galleries').select('*').eq('event_id', props.event.id).maybeSingle()
    gallery.value = g.data as Gallery | null
    if (gallery.value) {
      const res = await supabase.from('gallery_photos').select('*', { count: 'exact' }).eq('gallery_id', gallery.value.id).neq('review', 'blocked').order('taken_at').limit(PREVIEW)
      photos.value = (res.data ?? []) as GalleryPhoto[]
      count.value = res.count ?? photos.value.length
      urls.value = await signedUrls('gallery', photos.value.map(p => p.thumbnail_path))
    }
    loading.value = false
  }

  async function more (paths: string[]) {
    urls.value = { ...urls.value, ...await signedUrls('gallery', paths) }
  }

  onMounted(load)
</script>
