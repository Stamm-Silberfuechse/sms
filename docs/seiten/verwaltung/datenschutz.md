# Datenschutz

Das SMS ist auf die DSGVO ausgelegt. Die technische Seite:

- **Verschlüsselung:** Gesundheits- und Bankdaten, Angaben zu Ernährung und Allergien, Antworten bei Anmeldungen,
  Unterschriften, Dateien an Mitgliedern und SEPA-Dateien werden vom Server verschlüsselt, bevor sie in die Datenbank kommen. Der
  Schlüssel liegt nicht in der Datenbank. Jeder Wert ist an seinen Datensatz gebunden (siehe
  [Schlüssel und Verschlüsselung](../betrieb/schluessel.md)).
- **Protokoll:** Jeder Lesezugriff auf diese Daten wird mit Person und Zeit protokolliert.
- **Auskunft:** Alle können unter **Mein Konto** ihre Daten herunterladen; die Verwaltung kann das für jede Person.
- **Fristen:** Unter **Verwaltung → Datenschutz** stehen Aufbewahrungsfristen und was zu löschen fällig ist.
- **Einwilligungen:** Fotoerlaubnis nach Verwendung, Einwilligung für Gesundheitsangaben bei Anmeldungen, Zustimmung zur
  Nennung auf der Website.
- **Widerruf:** Wird die Einwilligung für Gesundheitsangaben widerrufen, löscht der Papierkorb in der Karte „Gesundheit“ der
  Mitgliedsseite alle Angaben der Person auf einmal (siehe [Mitglieder](../nutzung/mitglieder.md)); die Notfallkontakte bleiben.
- **Zweiter Faktor:** Gesundheits- und Bankdaten anderer Personen zeigt das SMS nur nach einer Anmeldung mit zweitem Faktor.

## Was die Betreiber*innen tun müssen

- Auftragsverarbeitungsverträge (Hosting, Mailserver, ggf. Speicher) abschließen.
- Verzeichnis der Verarbeitungstätigkeiten und Datenschutzhinweise erstellen; Vorlagen auf Deutsch liegen im Repository unter
  [`docs/privacy/`](https://github.com/Stamm-Silberfuechse/sms/tree/main/docs/privacy).
- Eine Kopie des Datenschlüssels (`DATA_KEY`) **außerhalb des Servers** aufbewahren.

Ausführlich: [`docs/privacy.md`](https://github.com/Stamm-Silberfuechse/sms/blob/main/docs/privacy.md).
