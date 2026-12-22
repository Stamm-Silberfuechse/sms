# Organisation

Unter **Verwaltung → Organisation** stellst du ein, was deine Organisation ausmacht:

- **Name und Farben:** eine Farbpalette für helles und dunkles Design; Gruppen und Kalender bekommen Farben daraus.
- **Mail:** Absendeadressen und der eigene SMTP-Server. Das Passwort wird verschlüsselt gespeichert und verlässt den Server nie.
  Die erste Absendeadresse verschickt auch Einladungen und Anmeldebestätigungen.
- **Rollen, Gruppenarten, Felder:** eigene Felder je Abschnitt (z. B. „kann schwimmen“ unter Allgemein).
- **Kalender:** welche Kalender es gibt, für wen sie sichtbar sind, ob sie in der Chronik erscheinen.
- **Speicher:** wo Dateien liegen: auf diesem Server, in einem S3-Speicher, in Nextcloud oder einer Google Shared Drive. Ein
  Umzug wird geführt: kopieren, prüfen, umschalten.
- **Website:** ein Zugang für die Website, die Termine und Gruppen (nur mit Zustimmung der Personen) abruft.

Vieles davon kommt beim Einrichten aus der [Konfigurationsdatei](../betrieb/konfiguration.md); was du in der App ergänzt,
bleibt beim erneuten `provision` erhalten.
