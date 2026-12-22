# Zugänge und Rollen

## Registrierungen freigeben

Selbst registrierte Zugänge warten auf Freigabe. Unter **Verwaltung → Zugänge** siehst du sie, verknüpfst sie mit einer Person
oder einem Haushalt und gibst sie frei. Abgelehnte Registrierungen sehen in der App nichts.

## Einladen

Über **Einladen** bekommt eine Person einen Link, mit dem sie ihren Zugang anlegt. Er ist danach schon mit der richtigen Person
verknüpft.

## Rollen

Rollen sind Gruppen in Authentik und werden in der App vergeben. Jede Rolle hat **Lese- und Schreibrechte je Bereich**
(Schreiben schließt Lesen ein), z. B.:

| Bereich | Rechte |
|---|---|
| Mitglieder | `persons.read`, `persons.write` |
| Gesundheit | `health.read`, `health.write` |
| Bank | `bank.read`, `bank.write` |
| Anmeldungen | `registrations.read`, `registrations.write` |
| Mails | `mails.read`, `mails.write`, `mails.approve` |
| Kassenbuch | `ledger.read`, `ledger.write`, `ledger.approve`, `fees.write` |
| Verwaltung | `org.admin`, `log.read`, `all` |

!!! warning "Gesundheitsdaten sparsam freigeben"
    `health.read` gibt Einsicht in die Gesundheitsdaten **aller** Mitglieder. Leitungen sehen die ihrer Gruppen ohnehin; für
    Fahrten vergibt die Stammesführung die Einsicht am Termin.

Welche Rollen es gibt, steht in der [Konfiguration](../betrieb/konfiguration.md); `provision` legt sie an und setzt ihre Rechte.

## Sperren

Ein gesperrter Zugang kann sich nicht mehr anmelden und sieht nichts mehr. Du kannst Zugänge außerdem abmelden oder den
zweiten Faktor zurücksetzen. Konten der Administration und technische Konten werden direkt in Authentik verwaltet.
