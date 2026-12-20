<template>
  <FormDialog
    v-model="open"
    max-width="720"
    readonly
    :subtitle="event.title"
    title="Titelbild"
    @open="reset"
  >
    <template #activator="{ props: activator }">
      <slot name="activator" :props="activator" />
    </template>

    <EventCoverBanner :focus="focus" :path="cover.path">
      <div v-if="!cover.path" class="empty text-medium-emphasis">
        <v-icon class="mb-1" icon="mdi-image-outline" size="32" />
        <div>Noch kein Titelbild</div>
      </div>
    </EventCoverBanner>

    <div class="actions mb-4">
      <v-btn
        color="primary"
        :loading="uploading"
        prepend-icon="mdi-upload"
        variant="flat"
        @click="input?.click()"
      >
        Bild hochladen
      </v-btn>

      <v-btn
        prepend-icon="mdi-image-multiple-outline"
        variant="tonal"
        @click="choosing = !choosing"
      >
        Aus der Galerie wählen
      </v-btn>

      <v-btn
        v-if="cover.photoId"
        color="error"
        prepend-icon="mdi-close"
        variant="text"
        @click="remove"
      >
        Entfernen
      </v-btn>

      <input
        ref="input"
        accept="image/*"
        hidden
        type="file"
        @change="upload"
      >
    </div>

    <template v-if="cover.photoId">
      <div class="text-label-large mb-1">Bildausschnitt</div>

      <v-slider
        v-model="focus"
        hide-details
        max="1"
        min="0"
        step="0.01"
        @end="saveFocus"
      />
    </template>

    <p class="text-body-small text-medium-emphasis mt-2">
      Das Bild liegt in der Galerie des Termins. Öffentlich (Anmeldeseite) wird es erst gezeigt, wenn es freigegeben ist
      und alle erkennbaren Personen darauf eine Fotoerlaubnis haben.
    </p>

    <div v-if="choosing" class="choices mt-3">
      <p v-if="photos.length === 0" class="text-medium-emphasis">Die Galerie hat noch keine Fotos.</p>

      <button
        v-for="p in photos"
        :key="p.id"
        class="choice"
        :class="{ 'choice--current': p.id === cover.photoId }"
        type="button"
        @click="choose(p.id)"
      >
        <v-img aspect-ratio="1" cover :src="urls[p.thumbnail_path]" />
      </button>
    </div>
  </FormDialog>
</template>

<script lang="ts" setup>
  // Choose, upload, adjust or remove the cover of an event. Changes apply at once (no save button).
  import type { Event, GalleryPhoto } from '@/types/db'
  import { reactive, ref } from 'vue'
  import EventCoverBanner from '@/components/calendar/EventCoverBanner.vue'
  import FormDialog from '@/components/FormDialog.vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { galleryForEvent, uploadPhoto } from '@/utils/gallery'
  import { signedUrls } from '@/utils/storage'

  const props = defineProps<{ event: Pick<Event, 'id' | 'title' | 'organization_id' | 'cover_photo_id' | 'cover_path' | 'cover_focus_y'> }>()
  const emit = defineEmits<{ changed: [] }>()

  const session = useSessionStore()
  const notify = useNotify()
  const open = ref(false)
  const input = ref<HTMLInputElement>()
  const uploading = ref(false)
  const choosing = ref(false)
  const focus = ref(0.5)
  const cover = reactive<{ photoId: string | null, path: string | null }>({ photoId: null, path: null })
  const photos = ref<GalleryPhoto[]>([])
  const urls = ref<Record<string, string>>({})

  function reset () {
    cover.photoId = props.event.cover_photo_id ?? null
    cover.path = props.event.cover_path ?? null
    focus.value = props.event.cover_focus_y ?? 0.5
    choosing.value = false
    loadPhotos()
  }

  async function loadPhotos () {
    const gallery = await supabase.from('galleries').select('id').eq('event_id', props.event.id).maybeSingle()
    if (!gallery.data) {
      photos.value = []
      return
    }
    const res = await supabase.from('gallery_photos').select('*').eq('gallery_id', gallery.data.id).neq('review', 'blocked').order('taken_at').limit(60)
    photos.value = (res.data ?? []) as GalleryPhoto[]
    urls.value = await signedUrls('gallery', photos.value.map(p => p.thumbnail_path))
  }

  /** sets the cover and reads back the copied paths */
  async function setCover (photoId: string | null) {
    const { data, error } = await supabase.from('events')
      .update({ cover_photo_id: photoId })
      .eq('id', props.event.id)
      .select('cover_photo_id, cover_path')
      .single()
    if (error) {
      throw error
    }
    cover.photoId = data.cover_photo_id
    cover.path = data.cover_path
    emit('changed')
  }

  async function choose (id: string) {
    try {
      await setCover(id)
      choosing.value = false
    } catch (error) {
      notify.error(describeError(error as Error))
    }
  }

  async function remove () {
    try {
      await setCover(null)
    } catch (error) {
      notify.error(describeError(error as Error))
    }
  }

  async function saveFocus () {
    const { error } = await supabase.from('events').update({ cover_focus_y: focus.value }).eq('id', props.event.id)
    if (error) {
      notify.error(describeError(error as Error))
      return
    }
    emit('changed')
  }

  async function upload (e: globalThis.Event) {
    const target = e.target as HTMLInputElement
    const file = target.files?.[0]
    target.value = ''
    if (!file) {
      return
    }
    uploading.value = true
    try {
      const gallery = await galleryForEvent(props.event.organization_id, props.event)
      const photo = await uploadPhoto(gallery, file)
      if (session.can('galleries.write')) {
        // reviewers approve their own upload; everybody else waits for review like any photo
        await supabase.from('gallery_photos').update({ review: 'approved' }).eq('id', photo.id)
      }
      await setCover(photo.id)
      await loadPhotos()
    } catch (error) {
      notify.error(describeError(error as Error))
    } finally {
      uploading.value = false
    }
  }
</script>

<style scoped>
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
@media (max-width: 599px) {
  .actions { flex-direction: column; }
  .actions > .v-btn { width: 100%; }
}
.empty {
  padding: 32px;
  text-align: center;
  border: 2px dashed rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 12px;
  width: 100%;
}
.choices {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
  gap: 6px;
}
.choice {
  padding: 0;
  border: 2px solid transparent;
  border-radius: 8px;
  overflow: hidden;
  cursor: pointer;
  background: none;
}
.choice--current { border-color: rgb(var(--v-theme-primary)); }
</style>
