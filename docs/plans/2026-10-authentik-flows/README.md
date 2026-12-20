# Authentik-Abläufe im SMS (#97, Folge von #29)

Ziel: Name, E-Mail-Adresse, Passwort, zweiter Faktor, Registrierung, Passwort vergessen und Einladung laufen in der App ab, ohne zu Authentik zu
wechseln. Die Anmeldung selbst (OIDC) bleibt bei Authentik.

## Wie es funktioniert

- **sms-api führt die Abläufe aus** (`deploy/api/src/flows.js`, Routen `routes/flows.js`): je Vorgang eine eigene Authentik-Sitzung (Cookie-Jar im
  Speicher, 15 min Leerlauf, 40 min Höchstdauer). Der Browser spricht nur mit sms-api, nie mit Authentiks Flow-Schnittstelle.
  Authentik antwortet nach jedem Schritt mit 302 auf die nächste Abfrage (wird verfolgt), verlangt `Referer`/`Origin` und den CSRF-Header
  (`authentik_csrf`-Cookie).
- **Eigenes Konto** (`POST /api/account/security`): sms-api meldet sich mit der E-Mail-Adresse des Logins (aus Authentik, nicht aus dem Browser) an
  und fragt nur Passwort (und zweiten Faktor) ab. Danach ist die Sitzung zehn Minuten "entsperrt" (gleitend) und erlaubt die Abläufe
  `profile` (`default-user-settings-flow`), `password`, `totp`, `static` sowie Geräteliste und -löschen (`/api/v3/authenticators/…` mit der eigenen
  Sitzung). Geprüft wird, dass die angemeldete Authentik-Person die des Tokens ist (`core/users/me` gegen `pk`). Das Dienstkonto `sms-platform-*`
  bekommt **keine** zusätzlichen Rechte; alles läuft mit der Sitzung der Person.
- **Öffentlich** (`POST /api/public/flows`): `registration` (`enrollment-approval`), `recovery` (`default-recovery-flow`), `invitation`
  (`AUTHENTIK_INVITATION_FLOW`, Token `itoken`). Gedrosselt (15 Starts je Adresse und 10 min, höchstens 200 offene Vorgänge, 60 Schritte je Vorgang).
  Einladungslinks zeigen jetzt auf `<PUBLIC_URL>/einladung/<token>`.
- **App**: `utils/flows.ts` (Typen, Texte, API), `components/flow/FlowRunner.vue` (zeichnet jeden Schritt: Identifikation, Passwort, Formulare, zweiter
  Faktor, Authenticator-App mit QR-Code (`qrcode`), Wiederherstellungscodes, E-Mail-Hinweis, Zustimmung, Zugriff verweigert),
  `components/flow/AccountFlowDialog.vue` (Mein Konto: bestätigen → Ablauf / Geräteliste), `pages/FlowPage.vue` (öffentliche Seiten
  `/registrieren`, `/passwort-vergessen`, `/einladung/:token`).

## Was bewusst bei Authentik bleibt

- **Sicherheitsschlüssel (WebAuthn)**: Browser binden sie an die Adresse, bei der sie eingerichtet werden (`auth.stamm-silberfuechse.de`); die App
  (`dev.sms…`, `beta.sms…`) darf sie nicht ansprechen (SecurityError beim Anlegen und Benutzen). Anzeigen und Entfernen geht im SMS, Einrichten über einen
  Link zu Authentik. Wer nur einen Schlüssel hat, bestätigt sich bei Authentik.
- **Der Link in der E-Mail** (Registrierung bestätigen, Passwort zurücksetzen) führt zu Authentik: Er zeigt dorthin, weil die Abläufe von allen Apps
  (SMS dev/beta, Fermate) gemeinsam genutzt werden und die Mail nicht weiß, in welche App sie gehört.
- **Anmeldung, Abmelden** (OIDC), Zustimmungsseiten der Anbieter (implizit, werden nicht angezeigt).
