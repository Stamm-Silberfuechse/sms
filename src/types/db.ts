// Row types of the tables the app uses (see deploy/db/migrations). Hand-written; keep in sync with
// the migrations.

/** granted per role; the session holds them expanded (write includes read, see migration 0015) */
export type Permission
  = | 'all' | 'org.admin' | 'persons.read' | 'persons.write' | 'health.read' | 'health.write' | 'bank.read' | 'bank.write'
    | 'groups.read' | 'groups.write' | 'events.write' | 'registrations.read' | 'registrations.write'
    | 'awards.read' | 'awards.write' | 'faces.read' | 'faces.write' | 'mails.read' | 'mails.write' | 'mails.approve' | 'fundsachen.write' | 'galleries.write' | 'feed.write' | 'media.read' | 'attendance.read' | 'log.read' | 'fees.read' | 'fees.write' | 'lists.write' | 'announcements.write' | 'documents.read' | 'documents.write' | 'signatures.read' | 'tickets.read' | 'tickets.write' | 'ledger.read' | 'ledger.write' | 'ledger.approve' | 'ledger.submit'

export type PersonStatus = 'applicant' | 'active' | 'paused' | 'former' | 'none'
export type HouseholdRole = 'guardian' | 'child' | 'adult'
export type GroupFunction = 'member' | 'leader'
export type FieldSection = 'general' | 'health' | 'bank'
export type FieldType = 'text' | 'textarea' | 'number' | 'date' | 'boolean' | 'select' | 'email' | 'tel'

export interface MailSender { key: string, name: string, address: string }

export interface OrgSettings {
  app_title?: string
  branding?: { primary?: string, primary_dark?: string, logo?: string }
  /** where the organization is at home: maps start there, address search prefers it */
  home?: { label: string, lat: number, lon: number }
  mail_senders?: MailSender[]
  /** Verwaltung → Datenschutz */
  privacy?: PrivacySettings
  /** Verwaltung → Organisation: signature false = registrations to events need no signature (default: yes) */
  registration?: { signature?: boolean }
  /** Verwaltung → Organisation: from this total (whole cents) a booking needs a second person's approval */
  ledger?: { approval_limit_cents?: number }
}

export interface PrivacySettings {
  policy_url?: string
  imprint_url?: string
  contact?: string
  /** retention in months: former members' health data, their bank data, diet/allergies/answers of registrations */
  health_months?: number
  bank_months?: number
  registration_months?: number
  /** sms-api deletes what is due every night */
  auto?: boolean
}

export interface MeOrganization {
  id: string
  slug: string
  name: string
  short_name: string
  settings: OrgSettings
  roles: string[]
  permissions: Permission[]
  led_groups: string[]
}

export interface MePerson {
  id: string
  organization_id: string
  first_name: string
  last_name: string
  nickname: string | null
  photo_path: string | null
  self: boolean
}

export interface Me {
  account_id: string
  platform_admin: boolean
  organizations: MeOrganization[]
  persons: MePerson[]
  /** households the login is linked to (it acts for their children) */
  households?: Array<{ id: string, organization_id: string, name: string }>
}

export interface Role {
  organization_id: string
  key: string
  name: string
  color: string
  permissions: Permission[]
  sort: number
}

export interface GroupKind { organization_id: string, key: string, name: string, color: string, sort: number }

export interface FieldDefinition {
  organization_id: string
  section: FieldSection
  key: string
  label: string
  type: FieldType
  options: string[]
  required: boolean
  active: boolean
  sort: number
}

export interface Person {
  id: string
  organization_id: string
  member_no: number | null
  status: PersonStatus
  first_name: string
  last_name: string
  nickname: string | null
  birthday: string | null
  birthplace: string | null
  nationality: string | null
  email: string | null
  phone: string | null
  mobile: string | null
  photo_path: string | null
  member_since: string | null
  member_until: string | null
  account_id: string | null
  custom: Record<string, unknown>
  /** consent for photos on the website and in public galleries */
  photo_consent: boolean
  photo_consent_at: string | null
  photo_consent_social: boolean
  photo_consent_social_at: string | null
  photo_consent_print: boolean
  photo_consent_print_at: string | null
}

export interface PersonDetails {
  organization_id: string
  person_id: string
  section: Exclude<FieldSection, 'general'>
  data: Record<string, unknown>
}

export interface EmergencyContact {
  id: string
  organization_id: string
  person_id: string
  name: string
  relation: string
  phone: string
  email: string
  sort: number
}

export interface Household {
  id: string
  organization_id: string
  name: string
  street: string
  zip: string
  city: string
  country: string
  lat: number | null
  lon: number | null
  phone: string
  email: string
}

/** a household with its members, as the member page loads it; hidden persons come back as null */
export interface HouseholdWithMembers extends Household {
  household_members: Array<{ role: HouseholdRole, person: Pick<Person, 'id' | 'first_name' | 'last_name' | 'mobile' | 'email' | 'photo_path'> | null }>
}

export interface Group {
  id: string
  organization_id: string
  parent_id: string | null
  kind: string | null
  name: string
  color: string | null
  sort: number
  /** profile picture and group picture, storage paths in the bucket "avatars" (<organization>/groups/<group>/...) */
  photo_path?: string | null
  banner_path?: string | null
}

export interface GroupMembership {
  organization_id: string
  group_id: string
  person_id: string
  function: GroupFunction
  since: string | null
}

export interface Attachment {
  path: string
  name: string
  size: number
  mime_type: string
}

export interface Event {
  id: string
  organization_id: string
  calendar_id: string | null
  title: string
  description: string
  location: string
  location_lat?: number | null
  location_lon?: number | null
  starts_at: string
  /** for all-day events: midnight after the last day (exclusive) */
  ends_at: string | null
  all_day: boolean
  attachments?: Attachment[]
  series_id?: string | null
  registration?: boolean
  registration_deadline?: string | null
  /** auto = until the deadline, open/closed = set by hand */
  registration_state?: 'auto' | 'open' | 'closed'
  registration_fee?: number | null
  registration_info?: string
  registration_fields?: RegistrationField[]
  registration_slug?: string | null
  /** a photo of the event's gallery; the paths are copies for lists */
  cover_photo_id?: string | null
  cover_path?: string | null
  cover_thumb_path?: string | null
  cover_focus_y?: number
  /** null = follows the calendar's Chronik default */
  in_chronik?: boolean | null
  feed_enabled?: boolean
  /** Halstücher are awarded at this event */
  awards_enabled?: boolean
  report_html?: string
  report_author_person_id?: string | null
  report_author_name?: string
  report_public?: boolean
  report_updated_at?: string | null
}

/** an own field of an event's registration form */
export interface RegistrationField {
  key: string
  label: string
  type: 'text' | 'textarea' | 'number' | 'boolean' | 'select' | 'date'
  options: string[]
  required: boolean
}

export type RegistrationStatus = 'registered' | 'cancelled'

export interface RegistrationSubmission {
  id: string
  contact_name: string
  contact_email: string
  contact_phone: string
  comment: string
  account_id: string | null
  created_at: string
}

export type PaymentMethod = 'sepa' | 'transfer' | 'cash'

export interface EventRegistration {
  id: string
  organization_id: string
  event_id: string
  submission_id: string
  person_id: string | null
  first_name: string
  last_name: string
  birthday: string | null
  diet: string
  allergies: string
  answers: Record<string, unknown>
  status: RegistrationStatus
  paid: boolean
  /** only while paid; null = unknown (marked paid before the methods were recorded) */
  payment_method: PaymentMethod | null
  paid_on: string | null
  payment_note: string
  /** null: not recorded */
  attended: boolean | null
  note: string
  created_at: string
}

export interface FundsacheMedia {
  path: string
  thumbnail_path: string
  mime_type: string
}

export interface Fundsache {
  id: string
  organization_id: string
  title: string
  description: string
  location: string
  found_on: string
  claimed: boolean
  /** somebody reported to be the owner (everybody sees this, not who) */
  owner_reported: boolean
  archived: boolean
  media: FundsacheMedia[]
  created_at: string
}

export type MailStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'sending' | 'sent' | 'failed'

export interface Mail {
  id: string
  organization_id: string
  sender: string
  subject: string
  body_plain: string
  body_html: string
  sent_html: string | null
  status: MailStatus
  include_guardians: boolean
  extra_recipients: string[]
  attachments: Attachment[]
  archived: boolean
  approved_by: string | null
  approved_at: string | null
  sent_at: string | null
  error: string | null
  template_id: string | null
  created_at: string
  created_by: string | null
  updated_at: string | null
}

export const MAIL_STATUS: Record<MailStatus, { label: string, color: string }> = {
  draft: { label: 'Entwurf', color: 'grey' },
  pending: { label: 'Wartet auf Freigabe', color: 'warning' },
  approved: { label: 'Freigegeben', color: 'info' },
  rejected: { label: 'Abgelehnt', color: 'error' },
  sending: { label: 'Wird versendet', color: 'info' },
  sent: { label: 'Versendet', color: 'success' },
  failed: { label: 'Fehlgeschlagen', color: 'error' },
}

export type PhotoReview = 'pending' | 'approved' | 'blocked'
export type PhotoFacesStatus = 'unchecked' | 'none' | 'consented' | 'unconsented'

export interface Gallery {
  id: string
  organization_id: string
  event_id: string | null
  title: string
  description: string
  published: boolean
  published_at: string | null
  public_slug: string
  cover_photo_id: string | null
  created_at: string
}

export interface GalleryPhoto {
  id: string
  organization_id: string
  gallery_id: string
  path: string
  thumbnail_path: string
  /** 'video': path is the recorded file, thumbnail_path (and the -md copy) its poster frame (#4) */
  kind?: 'photo' | 'video'
  mime_type?: string
  /** length of a video in seconds */
  duration?: number | null
  /** where in the video its cover was taken (seconds); null = at upload */
  poster_at?: number | null
  width: number | null
  height: number | null
  size: number | null
  taken_at: string | null
  caption: string
  review: PhotoReview
  /** derived from the tags and the consent of the people on it (never set by hand) */
  faces_status: PhotoFacesStatus
  /** someone finished tagging the people on it */
  faces_checked: boolean
  photographer_person_id: string | null
  photographer_name: string
  taken_at_source: 'exif' | 'video' | 'file' | 'manual'
  camera: string
  original_name: string
  created_at: string
  created_by: string | null
}

export type FaceIdentity = 'person' | 'unknown' | 'unrecognizable'

/** a person (or someone unknown) on a photo; box relative to the image (0..1), null = no box drawn */
export interface PhotoFace {
  id: string
  organization_id: string
  photo_id: string
  person_id: string | null
  identity: FaceIdentity
  box: { x: number, y: number, w: number, h: number } | null
  source: 'manual' | 'auto'
  confidence: number | null
  confirmed: boolean
}

/** someone who can be tagged (public.taggable_persons) */
export interface TaggablePerson {
  id: string
  first_name: string
  last_name: string
  nickname: string | null
  photo_path: string | null
  photo_consent: boolean
  photo_consent_social: boolean
  photo_consent_print: boolean
  status: PersonStatus
}

export const PHOTO_REVIEW: Record<PhotoReview, { label: string, color: string, icon: string }> = {
  pending: { label: 'Ungeprüft', color: 'grey', icon: 'mdi-clock-outline' },
  approved: { label: 'Freigegeben', color: 'success', icon: 'mdi-check-circle' },
  blocked: { label: 'Gesperrt', color: 'error', icon: 'mdi-cancel' },
}

export const FACES_STATUS: Record<PhotoFacesStatus, { label: string, color: string }> = {
  unchecked: { label: 'Personen nicht fertig markiert', color: 'grey' },
  none: { label: 'Keine erkennbaren Personen', color: 'success' },
  consented: { label: 'Alle mit Fotoerlaubnis', color: 'success' },
  unconsented: { label: 'Jemand ohne Fotoerlaubnis oder unbekannt', color: 'error' },
}

export const STATUS_LABELS: Record<PersonStatus, { label: string, color: string }> = {
  applicant: { label: 'Anwärter', color: 'info' },
  active: { label: 'Aktiv', color: 'success' },
  paused: { label: 'Pausiert', color: 'warning' },
  former: { label: 'Ehemalig', color: 'grey' },
  none: { label: 'Kein Mitglied', color: 'grey' },
}

export interface Hook {
  id: string
  organization_id: string
  area: string
  event: string
  to_creator: boolean
  to_actor: boolean
  to_roles: string[]
  note: string
  enabled: boolean
  created_at: string
}

/** an entry of the hook catalog (public.hook_events, migration 0105) */
export interface HookEvent {
  area: string
  event: string
  area_label: string
  label: string
  title: string
  gate: string | null
  check_table: string | null
  path: string
  batch: boolean
  sort: number
}

export interface AnnouncementLink { label: string, url: string }

/** a link of the start page's card "Links" */
export interface PortalLink {
  id: string
  title: string
  url: string
}

/** one entry of the notification center (#273); written by sms-api, the login marks it read or deletes it */
export interface AppNotification {
  id: string
  account_id: string
  topic: string
  title: string
  body: string
  url: string
  created_at: string
  read_at: string | null
}

export type TicketKind = 'wunsch' | 'fehler' | 'aenderung'
export type TicketStatus = 'offen' | 'in_arbeit' | 'erledigt' | 'abgelehnt'

export interface Ticket {
  id: string
  organization_id: string
  kind: TicketKind
  message: string
  page_url: string
  app_version: string
  user_agent: string
  status: TicketStatus
  note: string
  reporter_name: string
  answer: string
  answered_at: string | null
  notified_at: string | null
  created_at: string
  created_by: string
}

export interface Announcement {
  id: string
  organization_id: string
  title: string
  body_html: string
  links: AnnouncementLink[]
  event_id: string | null
  visible_from: string
  visible_until: string | null
  pushed_at: string | null
  created_at: string
  created_by: string | null
  announcement_groups?: Array<{ group_id: string }>
}

export interface MailTemplate {
  id: string
  organization_id: string
  name: string
  description: string
  mjml: string
  is_default: boolean
  created_at: string
  updated_at: string | null
}

export type PersonHistoryKind = 'created' | 'group_joined' | 'group_left' | 'group_function' | 'household_joined'
  | 'household_left' | 'household_role' | 'status' | 'login_linked' | 'login_unlinked' | 'independent'

export interface PersonHistoryEntry {
  id: number
  person_id: string
  kind: PersonHistoryKind
  details: Record<string, any>
  at: string
  by: string | null
}

/** an award of the organization: a Halstuch (e.g. the orange one) or a pin (e.g. for years in the music club) */
export interface AwardTrack {
  organization_id: string
  key: string
  name: string
  color: string
  kind: 'halstuch' | 'nadel'
  sort: number
}

/** a stage of a track, e.g. Sternwolf (blue badge) */
export interface AwardStage {
  organization_id: string
  key: string
  track: string
  name: string
  badge_color: string
  /** given after this many years (shown only) */
  years: number | null
  sort: number
}

export interface PersonAward {
  id: string
  organization_id: string
  person_id: string
  stage: string
  awarded_on: string
  event_id: string | null
  note: string
  created_at: string
}

export interface EventAttendance {
  organization_id: string
  event_id: string
  person_id: string
  attended: boolean
  note: string
}

/** a post of an event's live feed */
export interface EventPost {
  id: string
  organization_id: string
  event_id: string
  author_account: string
  author_person_id: string | null
  author_name: string
  body: string
  pinned: boolean
  like_count: number
  created_at: string
  updated_at: string | null
}

export interface LedgerAccount {
  id: string
  organization_id: string
  name: string
  kind: 'bank' | 'bar'
  /** whole cents */
  opening_cents: number
  opening_date: string
  active: boolean
  note: string
  sort: number
  /** creditor data of the direct debits collected onto this bank account, all empty when it collects none (#53) */
  creditor_name: string
  creditor_iban: string
  creditor_bic: string
  creditor_id: string
}

export interface LedgerCategory {
  id: string
  organization_id: string
  name: string
  active: boolean
  sort: number
}

export interface LedgerAction {
  id: string
  organization_id: string
  name: string
  starts_on: string | null
  ends_on: string | null
  /** whole cents */
  budget_cents: number | null
  status: 'offen' | 'abgeschlossen'
  event_id: string | null
  note: string
  /** trip settlement */
  participants: number | null
  km: number | null
  /** cents per kilometre */
  km_rate_cents: number
}

export interface LedgerSplit {
  id: string
  organization_id: string
  entry_id: string
  category_id: string | null
  action_id: string | null
  group_id: string | null
  /** whole cents */
  amount_cents: number
  note: string
}

export interface LedgerEntry {
  id: string
  organization_id: string
  kind: 'entry' | 'transfer'
  account_id: string
  entry_date: string
  direction: 'in' | 'out'
  /** whole cents, always positive; the direction says income or expense */
  amount_cents: number
  text: string
  status: 'draft' | 'pending' | 'booked' | 'reversed'
  year: number | null
  receipt_no: number | null
  reverses_id: string | null
  transfer_id: string | null
  booked_at: string | null
  submitted_by: string | null
  submitted_at: string | null
  approved_by: string | null
  reject_note: string
  ledger_splits?: LedgerSplit[]
  ledger_receipts?: Array<{ id: string }>
}

export interface LedgerYear {
  organization_id: string
  year: number
  closed_at: string
  closed_by: string | null
  note: string
  reopened_at: string | null
  reopen_note: string
}

export interface LedgerTemplate {
  id: string
  organization_id: string
  name: string
  account_id: string
  direction: 'in' | 'out'
  /** whole cents */
  amount_cents: number
  text: string
  category_id: string
  action_id: string | null
  group_id: string | null
  period: 'monthly' | 'quarterly' | 'yearly'
  anchor_day: number
  next_due: string
  active: boolean
}

export interface LedgerClaim {
  id: string
  organization_id: string
  created_by: string
  claimant_name: string
  title: string
  /** whole cents */
  amount_cents: number
  expense_date: string
  category_id: string | null
  action_id: string | null
  note: string
  status: 'submitted' | 'checked' | 'approved' | 'rejected' | 'paid'
  status_note: string
  entry_id: string | null
  created_at: string
  ledger_receipts?: Array<{ id: string }>
}

export interface LedgerStatement {
  id: string
  organization_id: string
  account_id: string
  period_from: string
  period_to: string
  /** whole cents, as the statement shows */
  closing_cents: number | null
  name: string
  mime_type: string
  size: number
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
}
