# Organisation

Unter **Verwaltung → Organisation** stellst du ein, was deine Organisation ausmacht:

- **Name und Farben:** eine Farbpalette für helles und dunkles Design; Gruppen und Kalender bekommen Farben daraus.
- **Mail:** Absendeadressen und der eigene SMTP-Server. Das Passwort wird verschlüsselt gespeichert und verlässt den Server nie.
  Die erste Absendeadresse verschickt auch Einladungen und Anmeldebestätigungen. Ohne eigenen Server verschickt das SMS über den
  Mailserver der Installation; läuft der nur im Testmodus, warnt die Seite (und der Newsletter-Dialog), dass nichts ankommt.
- **Rollen, Gruppenarten, Felder:** eigene Felder je Abschnitt (z. B. „kann schwimmen“ unter Allgemein).
- **Kalender:** welche Kalender es gibt, für wen sie sichtbar sind, ob sie in der Chronik erscheinen.
- **Speicher:** wo Dateien liegen: auf diesem Server, in einem S3-Speicher, in Nextcloud oder einer Google Shared Drive. Ein
  Umzug wird geführt: kopieren, prüfen, umschalten.
- **Website:** ein Zugang für die Website, die Termine und Gruppen (nur mit Zustimmung der Personen) abruft.

Vieles davon kommt beim Einrichten aus der [Konfigurationsdatei](../betrieb/konfiguration.md); was du in der App ergänzt,
bleibt beim erneuten `provision` erhalten.

## Google Kalender

Das SMS kann die Termine eines Kalenders in einen **Google-Kalender kopieren**, den du dann teilen kannst (Link, Abo, öffentlich).
Gepflegt wird nur im SMS: Was jemand direkt in Google ändert, überschreibt der nächste Abgleich. Abgeglichen wird wenige Sekunden nach
jeder Änderung und zusätzlich alle 15 Minuten.

Einrichten (einmal je Organisation):

1. In der [Google Cloud Console](https://console.cloud.google.com/) ein Projekt wählen oder anlegen und unter „APIs & Dienste“ die
   **Google Calendar API** aktivieren.
2. Unter „IAM & Verwaltung“ → „Dienstkonten“ ein **Dienstkonto** anlegen (Rollen braucht es keine), dort unter „Schlüssel“ einen
   neuen **JSON-Schlüssel** erstellen und die Datei herunterladen.
3. Im SMS unter **Verwaltung → Organisation → Kalender** bei „Google Kalender“ den Schlüssel hochladen. Das SMS speichert ihn
   verschlüsselt und zeigt danach nur noch die Adresse des Dienstkontos.
4. In Google Kalender jeden Kalender, der befüllt werden soll, mit dieser Adresse teilen: „Für bestimmte Personen freigeben“ →
   Berechtigung **„Änderungen an Terminen vornehmen“**.
5. Die **Kalender-ID** (Einstellungen des Kalenders → „Kalender integrieren“, z. B. `…@group.calendar.google.com`) im SMS beim
   passenden Kalender eintragen, mit „Prüfen“ testen und speichern.

Was in Google steht: Titel und Zeit, und solange „Ort und Beschreibung mitschicken“ an ist, auch Ort, Beschreibung, Gruppen, der Link
zur Anmeldung und ein Link zum Termin im SMS. Teilnehmende und andere Angaben zu Personen gehen nie mit. Auch vergangene Termine werden
kopiert. Wird ein Termin im SMS gelöscht, aus dem Kalender ausgeblendet oder in einen anderen Kalender verschoben, verschwindet oder
wandert auch die Kopie. Nimmst du beim SMS-Kalender die Google-Kalender-ID heraus, bleiben die Kopien in Google stehen und werden nur
nicht mehr aktualisiert; ebenso bei „Trennen“ (das löscht zusätzlich den Schlüssel). Der Link „Im SMS“ führt über einen
Weiterleitungs-Hinweis von Google, der sich nicht abschalten lässt.

### Alte Termine aus Google übernehmen

Termine aus Google-Kalendern, die vor dem SMS genutzt wurden, holst du mit **„Alte Termine übernehmen“**: Den alten Kalender mit der
Adresse des Dienstkontos teilen (Leserecht reicht), seine Kalender-ID, den Ziel-Kalender im SMS und den Zeitraum wählen, die Vorschau
prüfen und übernehmen. Serientermine kommen als einzelne Termine, abgesagte und die Kopien des SMS selbst bleiben weg, und ein zweiter
Lauf legt nichts doppelt an. Übernommen werden Titel, Zeit, Ort und Beschreibung (als Text).
