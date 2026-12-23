<template>
  <v-app>
    <v-app-bar color="primary" density="comfortable" flat>
      <v-app-bar-title class="font-Quicksand font-weight-bold">{{ data?.gallery.organization ?? config.title }}</v-app-bar-title>

      <PublicAccountMenu />
    </v-app-bar>

    <v-main>
      <v-container max-width="1400">
        <div v-if="loading" class="d-flex justify-center pt-16">
          <v-progress-linear
            color="primary"
            height="6"
            indeterminate
            rounded
            style="max-width: 200px;"
          />
        </div>

        <v-card v-else-if="!data" class="mt-12 pa-8 text-center" variant="flat">
          <v-icon class="mb-2" color="medium-emphasis" icon="mdi-image-off-outline" size="48" />
          <p class="text-medium-emphasis">{{ error }}</p>
        </v-card>

        <template v-else>
          <div class="mt-4 mb-6">
            <h1 class="heading text-primary font-Quicksand font-weight-bold">{{ data.gallery.title }}</h1>

            <p v-if="data.gallery.starts_at" class="text-medium-emphasis mt-1">
              {{ formatRange({ starts_at: data.gallery.starts_at, ends_at: data.gallery.ends_at, all_day: data.gallery.all_day }) }}
            </p>

            <p v-if="data.gallery.description" class="mt-3" style="white-space: pre-line;">{{ data.gallery.description }}</p>
          </div>

          <v-card v-if="data.report" class="mb-6" variant="flat">
            <v-card-item>
              <v-card-title>Fahrtenbericht</v-card-title>
              <v-card-subtitle v-if="data.report.author">von {{ data.report.author }}</v-card-subtitle>
            </v-card-item>

            <v-card-text>
              <!-- eslint-disable-next-line vue/no-v-html -- cleaned on the server (sanitize-html, editor tags only) -->
              <div v-html="data.report.html" />
            </v-card-text>
          </v-card>

          <p v-if="data.photos.length === 0" class="text-medium-emphasis">Hier sind noch keine Fotos oder Videos.</p>
          <div v-else class="d-flex justify-end mt-n4 mb-1"><TileZoom /></div>
          <PhotoGrid :photos="photos" :urls="urls" @open="i => { index = i; lightbox = true }" />
          <PhotoLightbox v-model="lightbox" v-model:index="index" :photos="photos" :urls="urls" />
        </template>

        <PrivacyLinks v-if="data" :imprint-url="data.gallery.imprint_url" :privacy-url="data.gallery.privacy_url" />
      </v-container>
    </v-main>
  </v-app>
</template>

<script lang="ts" setup>
  import type { GalleryPhoto } from '@/types/db'
  import { computed, onMounted, ref } from 'vue'
  import { useRoute } from 'vue-router'
  import { useTheme } from 'vuetify'
  import PhotoGrid from '@/components/gallery/PhotoGrid.vue'
  import PhotoLightbox from '@/components/gallery/PhotoLightbox.vue'
  import TileZoom from '@/components/gallery/TileZoom.vue'
  import PrivacyLinks from '@/components/PrivacyLinks.vue'
  import PublicAccountMenu from '@/components/PublicAccountMenu.vue'
  import { useConfig } from '@/config'
  import { applyBranding } from '@/plugins/vuetify'
  import { formatRange } from '@/utils/events'
  import { variantPath } from '@/utils/images'

  interface PublicGallery {
    gallery: {
      title: string
      description: string
      organization: string
      branding?: { primary?: string, primary_dark?: string }
      privacy_url: string | null
      imprint_url: string | null
      starts_at: string | null
      ends_at: string | null
      all_day: boolean
    }
    report: { html: string, author: string | null } | null
    photos: {
      id: string
      url: string
      thumbnail_url: string
      /** videos: the 1024 px poster frame */
      poster_url?: string | null
      kind?: 'photo' | 'video'
      duration?: number | null
      width: number
      height: number
      caption: string
      taken_at: string | null
      photographer: string | null
    }[]
  }

  const config = useConfig()
  const route = useRoute()
  const theme = useTheme()
  const data = ref<PublicGallery | null>(null)
  const loading = ref(true)
  const error = ref('')
  const lightbox = ref(false)
  const index = ref(0)

  // the shared grid and lightbox work on storage paths; here the "paths" are keys made of the photo ids
  // (a video's key ends in .mp4, so its poster frame is found by the usual name of the copy)
  const keyOf = (p: PublicGallery['photos'][number]) => p.kind === 'video' ? `${p.id}/video.mp4` : `${p.id}:full`
  const photos = computed<GalleryPhoto[]>(() => (data.value?.photos ?? []).map(p => ({
    id: p.id, path: keyOf(p), thumbnail_path: `${p.id}:thumb`, caption: p.caption, taken_at: p.taken_at,
    width: p.width, height: p.height, photographer_name: p.photographer ?? '', kind: p.kind ?? 'photo', duration: p.duration ?? null,
  }) as GalleryPhoto))
  const urls = computed(() => Object.fromEntries((data.value?.photos ?? [])
    .flatMap(p => [[keyOf(p), p.url], [`${p.id}:thumb`, p.thumbnail_url],
                   ...(p.kind === 'video' && p.poster_url ? [[variantPath(keyOf(p), 'md'), p.poster_url]] : [])])))

  onMounted(async () => {
    try {
      const res = await fetch(`/api/public/galleries/${encodeURIComponent(route.params.slug as string)}`)
      const body = await res.json()
      if (!res.ok) {
        error.value = body.error ?? 'Diese Galerie gibt es nicht.'
        return
      }
      data.value = body as PublicGallery
      applyBranding(theme, data.value.gallery.branding)
      document.title = `${data.value.gallery.title} – ${data.value.gallery.organization}`
    } catch {
      error.value = 'Die Galerie konnte nicht geladen werden.'
    } finally {
      loading.value = false
    }
  })
</script>
