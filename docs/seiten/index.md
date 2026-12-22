---
hide:
  - navigation
---

# SMS – Silberfuchs-Management-System

Das SMS ist eine Web-App für Pfadfinderstämme und ähnliche Gruppen: Mitglieder und ihre Familien, Gruppen und Leitungen,
Termine mit Anmeldung, Fotos und Chronik, Rundmails, Kassenbuch und Beiträge. Es wurde für den Stamm Silberfüchse gebaut und
lässt sich von jeder Organisation nutzen: Alles, was eine Organisation ausmacht (Rollen, Gruppenarten, Felder, Kalender, Farben),
steht in einer Konfigurationsdatei oder wird in der App eingestellt.

<div class="grid cards" markdown>

-   :material-account-group-outline: **Nutzung**

    ---

    Für alle, die das SMS benutzen: Mitglieder, Eltern, Leitungen.

    [:octicons-arrow-right-24: Zur Nutzung](nutzung/index.md)

-   :material-shield-account-outline: **Verwaltung**

    ---

    Zugänge und Rollen vergeben, die Organisation einrichten, Datenschutz.

    [:octicons-arrow-right-24: Zur Verwaltung](verwaltung/index.md)

-   :material-server-outline: **Betrieb**

    ---

    Installation, Konfiguration, Updates, Backups und Schlüssel.

    [:octicons-arrow-right-24: Zum Betrieb](betrieb/index.md)

-   :material-code-tags: **Entwicklung**

    ---

    Aufbau, Tests und wie du mitmachen kannst.

    [:octicons-arrow-right-24: Zur Entwicklung](entwicklung/index.md)

</div>

## Auf einen Blick

- **Eine Anmeldung für alles:** Anmelden geht über [Authentik](https://goauthentik.io). Eltern handeln für ihre Kinder,
  ohne dass die Kinder ein eigenes Konto brauchen; später kann ein Kind einen eigenen Zugang bekommen.
- **Rechte je Bereich:** Rollen haben Lese- und Schreibrechte je Bereich (Mitglieder, Gesundheit, Bank, Anmeldungen …).
  Wer eine Gruppe leitet, sieht deren Mitglieder auch ohne Rolle.
- **Datenschutz eingebaut:** Gesundheits- und Bankdaten werden verschlüsselt gespeichert, jeder Zugriff wird protokolliert,
  und alle können ihre eigenen Daten herunterladen.
- **Freie Software:** veröffentlicht unter der [EUPL-1.2](https://github.com/Stamm-Silberfuechse/sms/blob/main/LICENSE).

!!! tip "Hilfe in der App"
    In der App öffnet ++ctrl+k++ (oder ++slash++) die Suche, ++question++ zeigt alle Tastenkürzel. Unter
    **Einstellungen → Einführung wiederholen** startet die geführte Tour noch einmal.
