# Verwaltung

Unter **Verwaltung** richten Administration und Stammesführung die Organisation ein. Die wichtigsten Seiten:

| Seite | Wofür | Recht |
|---|---|---|
| [Zugänge & Rollen](zugaenge.md) | Registrierungen freigeben, Rollen vergeben, Zugänge sperren | `org.admin` |
| [Organisation](organisation.md) | Name, Farben, Absendeadressen, Rollen, Gruppenarten, Felder, Kalender, Speicher | `org.admin` |
| Mailvorlagen | MJML-Vorlagen für Rundmails | `org.admin` |
| [Benachrichtigungen](benachrichtigungen.md) | wer bei welchem Ereignis benachrichtigt wird (Fundsachen, Termine, Anmeldungen, Freigaben …) | `org.admin` |
| Dateien und Medien | Speicherbelegung, verwaiste Dateien | `media.read` |
| [Datenschutz](datenschutz.md) | Status, Fristen, Löschen, was fällig ist | `org.admin` |
| Protokoll | jede Aktion mit Zeit und Person, ein Jahr lang | `log.read` |

## Rollentausch

Wer administriert, kann die App **als eine andere Rolle** oder **als Mitglied** ansehen („Ansehen als …“ im Menü). Angeboten
werden nur Rollen mit nicht mehr Rechten als den eigenen; der Beginn wird protokolliert.
