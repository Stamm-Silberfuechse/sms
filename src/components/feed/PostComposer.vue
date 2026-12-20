<template>
  <v-card variant="flat">
    <v-card-text>
      <v-textarea
        v-model="text"
        auto-grow
        counter="2000"
        hide-details="auto"
        label="Was ist heute passiert?"
        rows="2"
      />

      <div v-if="files.length > 0" class="chosen">
        <div v-for="(f, i) in files" :key="i" class="chosen__item">
          <img alt="" :src="previews[i]">

          <v-btn
            aria-label="Foto entfernen"
            class="chosen__remove"
            density="compact"
            icon="mdi-close"
            size="x-small"
            @click="remove(i)"
          />
        </div>
      </div>

      <p class="text-body-small text-medium-emphasis mt-2">
        Keine Nachnamen von Kindern. Die Fotos erscheinen auch in der Galerie des Termins, die alle Mitglieder sehen.
      </p>
    </v-card-text>

    <v-card-actions>
      <v-btn
        :disabled="busy || files.length >= 20"
        prepend-icon="mdi-image-plus-outline"
        variant="text"
        @click="input?.click()"
      >
        Fotos
      </v-btn>

      <span v-if="busy" class="text-body-medium text-medium-emphasis">Foto {{ done }} von {{ files.length }} …</span>

      <v-spacer />

      <v-btn
        color="primary"
        :disabled="!text.trim() && files.length === 0"
        :loading="busy"
        variant="flat"
        @click="post"
      >
        {{ failed ? 'Erneut versuchen' : 'Posten' }}
      </v-btn>
    </v-card-actions>

    <input
      ref="input"
      accept="image/*"
      class="d-none"
      multiple
      type="file"
      @change="picked"
    >
  </v-card>
</template>

<script lang="ts" setup>
  // Writes a post: text and up to 20 photos. Photos go into the event's gallery first, then the post is created and
  // the photos are attached. A failed upload keeps text and photos so the post can be tried again on a bad connection.
  import type { Event } from '@/types/db'
  import { onBeforeUnmount, ref, watch } from 'vue'
  import { useNotify } from '@/composables/notify'
  import { describeError, supabase } from '@/plugins/supabase'
  import { useSessionStore } from '@/stores/session'
  import { galleryForEvent, uploadPhoto } from '@/utils/gallery'

  const props = defineProps<{ event: Pick<Event, 'id' | 'title' | 'organization_id'> }>()
  const emit = defineEmits<{ posted: [] }>()

  const session = useSessionStore()
  const notify = useNotify()
  const input = ref<HTMLInputElement>()
  const draftKey = `sms-feed-draft-${props.event.id}`
  const text = ref((() => {
    try {
      return localStorage.getItem(draftKey) ?? ''
    } catch {
      return ''
    }
  })())
  const files = ref<File[]>([])
  const previews = ref<string[]>([])
  const busy = ref(false)
  const failed = ref(false)
  const done = ref(0)
  /** photos already stored when a try fails halfway, so a retry doesn't upload them twice */
  const stored = new Map<File, string>()

  watch(text, value => {
    try {
      if (value) {
        localStorage.setItem(draftKey, value)
      } else {
        localStorage.removeItem(draftKey)
      }
    } catch {
      // the draft just isn't kept
    }
  })

  function picked (e: globalThis.Event) {
    const list = [...((e.target as HTMLInputElement).files ?? [])].filter(f => f.type.startsWith('image/'))
    ;(e.target as HTMLInputElement).value = ''
    files.value = [...files.value, ...list].slice(0, 20)
    refreshPreviews()
  }

  function remove (i: number) {
    stored.delete(files.value[i]!)
    files.value = files.value.filter((_, j) => j !== i)
    refreshPreviews()
  }

  function refreshPreviews () {
    for (const url of previews.value) {
      URL.revokeObjectURL(url)
    }
    previews.value = files.value.map(f => URL.createObjectURL(f))
  }
  onBeforeUnmount(() => {
    for (const url of previews.value) {
      URL.revokeObjectURL(url)
    }
  })

  async function post () {
    busy.value = true
    failed.value = false
    done.value = stored.size
    try {
      const gallery = await galleryForEvent(props.event.organization_id, props.event)
      const self = session.selfPerson
      for (const file of files.value) {
        if (!stored.has(file)) {
          const photo = await uploadPhoto(gallery, file, { photographerPersonId: self?.id ?? null })
          stored.set(file, photo.id)
        }
        done.value = stored.size
      }
      const { data, error } = await supabase.from('event_posts')
        .insert({ organization_id: props.event.organization_id, event_id: props.event.id, body: text.value.trim(), author_person_id: self?.id ?? null })
        .select('id')
        .single()
      if (error) {
        throw error
      }
      if (stored.size > 0) {
        const attach = await supabase.from('gallery_photos').update({ post_id: data.id }).in('id', [...stored.values()])
        if (attach.error) {
          throw attach.error
        }
      }
      text.value = ''
      files.value = []
      stored.clear()
      refreshPreviews()
      emit('posted')
    } catch (error) {
      failed.value = true
      notify.error(`Der Beitrag wurde nicht gepostet: ${describeError(error as Error)}`)
    } finally {
      busy.value = false
    }
  }
</script>

<style scoped>
.chosen { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.chosen__item { position: relative; width: 72px; height: 72px; }
.chosen__item img { width: 100%; height: 100%; object-fit: cover; border-radius: 6px; }
.chosen__remove { position: absolute; top: 2px; right: 2px; }
</style>
