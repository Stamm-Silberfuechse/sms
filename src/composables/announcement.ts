// The announcement dialog opened from elsewhere (the event dialog, #74): it lives in the layout so it survives the page change that follows
// saving an event. `requestAnnouncement(prefill)` opens it; `announcementsChanged` counts saves so the start page can reload.
import type { AnnouncementPrefill } from '@/utils/announcements'
import { ref } from 'vue'

export const announcementPrefill = ref<AnnouncementPrefill | null>(null)
export const announcementOpen = ref(false)
export const announcementsChanged = ref(0)

export function requestAnnouncement (prefill: AnnouncementPrefill) {
  announcementPrefill.value = prefill
  announcementOpen.value = true
}
