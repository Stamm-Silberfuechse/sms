# Architektur

## Grundidee

Das SMS nutzt ein **abgespecktes, selbst gehostetes Supabase** ohne dessen eigene Anmeldung (GoTrue). Die App meldet sich bei
Authentik an (OIDC mit PKCE) und schickt dessen Access Token direkt an PostgREST, Realtime und Storage. Jeder Dienst prüft das
Token gegen Authentiks öffentlichen Schlüssel; `auth.uid()` ist die UUID des Authentik-Kontos.

**Die Zugriffsregeln stehen in der Datenbank** (Row-Level Security). Die App fragt die Datenbank direkt ab; was jemand sehen
oder ändern darf, entscheiden Policies und Funktionen im Schema `app` (z. B. `app.can(org, 'persons.read')`).

## sms-api

Ein kleiner Dienst für das, was nicht in die Datenbank gehört:

- Verschlüsselung (`src/vault.js`) und alle Zugriffe auf verschlüsselte Daten (`/api/sensitive/*`), als die anfragende Person,
  damit Row-Level Security weiter gilt,
- Mails (SMTP, MJML), Web Push, Authentik-Verwaltung über ein Dienstkonto, Authentik-Flows in der App,
- öffentliche Endpunkte (Anmeldung per Link, Galerien, Website-API), Kartenkacheln, Adresssuche,
- Speicher-Gateway steuern, Bildkopien, Aufräumen.

## Rollen und Rechte

Rollen sind Authentik-Gruppen mit dem Attribut `{"sms": {"org", "role"}}`. Ein Scope-Mapping schreibt sie als Claim `sms` ins
Token; die Datenbank liest sie daraus. Die Rechte jeder Rolle stehen in der Tabelle `roles` und kommen aus der Konfiguration.

## Datenmodell (Auszug)

```mermaid
erDiagram
  organizations ||--o{ persons : hat
  organizations ||--o{ groups : hat
  households ||--o{ household_members : hat
  persons ||--o{ household_members : ist
  persons ||--o{ group_memberships : ist
  groups ||--o{ group_memberships : hat
  persons ||--o{ person_details : "Gesundheit, Bank (verschlüsselt)"
  events ||--o{ event_registrations : hat
  accounts ||--o| persons : "Login"
```

Migrationen liegen in `deploy/db/migrations/` und werden in einer Transaktion je Datei eingespielt.
