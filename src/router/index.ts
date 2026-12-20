import type { Permission } from '@/types/db'
import type { RouteLocationNormalized } from 'vue-router'
import { createRouter, createWebHistory } from 'vue-router'
import { checkConnection, online } from '@/composables/connection'
import { currentUser, justLoggedOut, login } from '@/plugins/auth'
import { useSessionStore } from '@/stores/session'
import { isNetworkError } from '@/utils/offline'

declare module 'vue-router' {
  interface RouteMeta {
    /** public page, no sign-in needed */
    public?: boolean
    /** works without the server (#283): no sign-in check, no data from the server */
    offline?: boolean
    /** any of these permissions (or leading a group, if leaders is set) opens the page */
    permissions?: Permission[]
    leaders?: boolean
  }
}

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      component: () => import('@/layouts/Default.vue'),
      children: [
        { path: '', name: 'home', component: () => import('@/pages/Home.vue') },
        {
          path: 'mitglieder',
          name: 'members',
          meta: { permissions: ['persons.read'], leaders: true },
          component: () => import('@/pages/members/Index.vue'),
        },
        {
          path: 'mitglieder/haushalte',
          name: 'households',
          meta: { permissions: ['persons.read'] },
          component: () => import('@/pages/households/Index.vue'),
        },
        {
          path: 'mitglieder/haushalte/:id',
          name: 'household',
          meta: { permissions: ['persons.read'] },
          component: () => import('@/pages/households/Household.vue'),
        },
        { path: 'mitglieder/:id', name: 'member', component: () => import('@/pages/members/Member.vue') },
        { path: 'mitglieder/:id/fotos', name: 'member-photos', component: () => import('@/pages/members/Photos.vue') },
        { path: 'mitglieder/gruppen', name: 'groups', component: () => import('@/pages/groups/Index.vue') },
        { path: 'mitglieder/organigramm', name: 'org-chart', component: () => import('@/pages/groups/OrgChart.vue') },
        // for logins without the member pages: the same chart on a page of its own, read only
        { path: 'organigramm', name: 'org-chart-view', component: () => import('@/pages/groups/OrgChart.vue') },
        // the former address of the groups page
        { path: 'gruppen', redirect: to => ({ name: 'groups', query: to.query }) },
        { path: 'kalender', name: 'calendar', component: () => import('@/pages/calendar/Index.vue') },
        { path: 'kalender/reihe/:id/anwesenheit', name: 'series-attendance', component: () => import('@/pages/calendar/SeriesAttendance.vue') },
        { path: 'termine/:id', name: 'event', component: () => import('@/pages/calendar/Event.vue') },
        { path: 'termine/:id/feed', name: 'event-feed', component: () => import('@/pages/calendar/Feed.vue') },
        { path: 'fundsachen', name: 'fundsachen', component: () => import('@/pages/fundsachen/Index.vue') },
        { path: 'fotos', name: 'galleries', component: () => import('@/pages/galleries/Index.vue') },
        { path: 'fotos/:id', name: 'gallery', component: () => import('@/pages/galleries/Gallery.vue') },
        {
          path: 'fotos/:id/personen',
          name: 'gallery-tag',
          meta: { permissions: ['faces.write'] },
          component: () => import('@/pages/galleries/Tag.vue'),
        },
        {
          path: 'mails',
          name: 'mails',
          meta: { permissions: ['mails.read'] },
          component: () => import('@/pages/mails/Index.vue'),
        },
        {
          path: 'mails/versendet',
          name: 'mails-sent',
          meta: { permissions: ['mails.read'] },
          component: () => import('@/pages/mails/Index.vue'),
        },
        {
          path: 'mails/archiv',
          name: 'mails-archived',
          meta: { permissions: ['mails.read'] },
          component: () => import('@/pages/mails/Index.vue'),
        },
        {
          path: 'mails/neu',
          name: 'mail-new',
          meta: { permissions: ['mails.write'] },
          component: () => import('@/pages/mails/Edit.vue'),
        },
        {
          path: 'mails/:id',
          name: 'mail',
          meta: { permissions: ['mails.read'] },
          component: () => import('@/pages/mails/Edit.vue'),
        },
        {
          path: 'verwaltung',
          name: 'admin',
          meta: { permissions: ['org.admin', 'persons.write', 'mails.approve', 'media.read', 'tickets.read'] },
          component: () => import('@/pages/admin/Index.vue'),
        },
        {
          path: 'verwaltung/zugaenge',
          name: 'admin-logins',
          meta: { permissions: ['org.admin', 'persons.write'] },
          component: () => import('@/pages/admin/Logins.vue'),
        },
        {
          path: 'verwaltung/organisation',
          name: 'admin-organization',
          meta: { permissions: ['org.admin'] },
          component: () => import('@/pages/admin/Organization.vue'),
        },
        {
          path: 'verwaltung/links',
          name: 'admin-links',
          meta: { permissions: ['org.admin'] },
          component: () => import('@/pages/admin/Links.vue'),
        },
        {
          path: 'verwaltung/ankuendigungen',
          name: 'admin-announcements',
          meta: { permissions: ['announcements.write'] },
          component: () => import('@/pages/admin/Announcements.vue'),
        },
        {
          path: 'verwaltung/benachrichtigungen',
          name: 'admin-hooks',
          meta: { permissions: ['org.admin'] },
          component: () => import('@/pages/admin/Hooks.vue'),
        },
        {
          path: 'verwaltung/mailvorlagen',
          name: 'admin-mail-templates',
          meta: { permissions: ['org.admin'] },
          component: () => import('@/pages/admin/MailTemplates.vue'),
        },
        {
          path: 'verwaltung/mailvorlagen/:id',
          name: 'admin-mail-template',
          meta: { permissions: ['org.admin'] },
          component: () => import('@/pages/admin/MailTemplate.vue'),
        },
        {
          path: 'verwaltung/dateien',
          name: 'admin-files',
          meta: { permissions: ['org.admin', 'media.read'] },
          component: () => import('@/pages/admin/Files.vue'),
        },
        // the former page "Medien" is a tab of "Dateien" now
        { path: 'verwaltung/medien', redirect: { name: 'admin-files' } },
        {
          path: 'verwaltung/datenschutz',
          name: 'admin-privacy',
          meta: { permissions: ['org.admin'] },
          component: () => import('@/pages/admin/Privacy.vue'),
        },
        {
          path: 'verwaltung/tickets',
          name: 'admin-tickets',
          meta: { permissions: ['tickets.read'] },
          component: () => import('@/pages/admin/Tickets.vue'),
        },
        {
          path: 'verwaltung/protokoll',
          name: 'admin-log',
          meta: { permissions: ['log.read'] },
          component: () => import('@/pages/admin/Log.vue'),
        },
        {
          path: 'finanzen',
          name: 'finance',
          // merged into the Kassenbuch (#332); old links keep working
          redirect: to => ({ name: 'ledger', query: { tab: ({ runs: 'runs', settings: 'sepa' } as Record<string, string>)[String(to.query.tab)] ?? 'fees' } }),
        },
        {
          path: 'auslagen',
          name: 'claims',
          meta: { permissions: ['ledger.submit', 'ledger.write', 'ledger.approve'], leaders: true },
          component: () => import('@/pages/claims/Index.vue'),
        },
        {
          path: 'kassenbuch',
          name: 'ledger',
          meta: { permissions: ['ledger.read', 'fees.read'] },
          component: () => import('@/pages/ledger/Index.vue'),
        },
        {
          path: 'mitglieder/listen',
          name: 'lists',
          meta: { permissions: ['lists.write'], leaders: true },
          component: () => import('@/pages/lists/Index.vue'),
        },
        {
          path: 'mitglieder/listen/:id',
          name: 'list',
          meta: { permissions: ['lists.write'], leaders: true },
          component: () => import('@/pages/lists/List.vue'),
        },
        { path: 'verlauf', redirect: { name: 'history' } },
        { path: 'konto/verlauf', name: 'history', component: () => import('@/pages/Account.vue') },
        { path: 'konto', name: 'account', component: () => import('@/pages/Account.vue') },
        { path: 'notifications', name: 'notifications', component: () => import('@/pages/Notifications.vue') },
        { path: 'aenderungen', name: 'changelog', component: () => import('@/pages/Changelog.vue') },
        { path: 'einstellungen', name: 'settings', component: () => import('@/pages/Settings.vue') },
        { path: 'kein-zugriff', name: 'no-access', component: () => import('@/pages/NoAccess.vue') },
      ],
    },
    {
      path: '/',
      component: () => import('@/layouts/Blank.vue'),
      children: [
        { path: 'anmelden', name: 'login', meta: { public: true }, component: () => import('@/pages/Login.vue') },
        { path: 'registrieren', name: 'register', meta: { public: true }, props: { flow: 'registration' }, component: () => import('@/pages/FlowPage.vue') },
        { path: 'passwort-vergessen', name: 'recover', meta: { public: true }, props: { flow: 'recovery' }, component: () => import('@/pages/FlowPage.vue') },
        { path: 'einladung/:token', name: 'invitation', meta: { public: true }, props: { flow: 'invitation' }, component: () => import('@/pages/FlowPage.vue') },
        { path: 'auth/callback', name: 'callback', meta: { public: true }, component: () => import('@/pages/AuthCallback.vue') },
      ],
    },
    // without a connection to the server (#283): own simple layout, nothing from the server
    { path: '/offline', name: 'offline', meta: { offline: true }, component: () => import('@/pages/offline/Index.vue') },
    { path: '/offline/:id', name: 'offline-bundle', meta: { offline: true }, component: () => import('@/pages/offline/Bundle.vue') },
    // published galleries: no login, own simple layout
    { path: '/galerie/:slug', name: 'public-gallery', meta: { public: true }, component: () => import('@/pages/public/Gallery.vue') },
    // event registration: no login needed (new families), signed-in parents can pick their children
    { path: '/anmeldung/:slug', name: 'public-registration', meta: { public: true }, component: () => import('@/pages/public/Registration.vue') },
    { path: '/:rest(.*)*', redirect: '/' },
  ],
  scrollBehavior: () => ({ top: 0 }),
})

/** the offline page, coming back to `to` once the server answers again */
const offline = (to: RouteLocationNormalized) => ({ name: 'offline', query: { from: to.fullPath } })

router.beforeEach(async to => {
  if (to.meta.public || to.meta.offline) {
    return true
  }
  // known to be offline: check once more before leaving for the offline page
  if (!online.value && !await checkConnection()) {
    return offline(to)
  }
  if (!await currentUser()) {
    // the session could not be renewed because the server is out of reach: no sign-in redirect, which would fail too
    if (!await checkConnection()) {
      return offline(to)
    }
    // after a logout, show the login page instead of signing in again right away
    if (justLoggedOut()) {
      return { name: 'login' }
    }
    // with an Authentik session (e.g. coming from its app overview) this returns without a prompt
    await login(to.fullPath)
    return false
  }
  const session = useSessionStore()
  if (!session.me) {
    try {
      await session.load()
    } catch (error) {
      console.error(error)
      if (isNetworkError(error) || !await checkConnection()) {
        return offline(to)
      }
      return to.name === 'no-access' ? true : { name: 'no-access', query: { reason: 'error' } }
    }
  }
  if (!session.org && to.name !== 'no-access' && to.name !== 'settings') {
    return { name: 'no-access' }
  }
  const needed = to.meta.permissions
  if (needed && !needed.some(p => session.can(p)) && !(to.meta.leaders && session.isLeader)) {
    return { name: 'no-access' }
  }
  return true
})

export default router
