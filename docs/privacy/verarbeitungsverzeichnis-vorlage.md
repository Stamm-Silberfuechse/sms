# Verzeichnis von Verarbeitungstätigkeiten (Art. 30 DSGVO) – Vorlage

> Vorlage für eine Organisation, die das SMS betreibt. Keine Rechtsberatung: vor der Verwendung anpassen und prüfen
> lassen (z. B. vom Datenschutz des Landes- oder Bundesverbands). Platzhalter stehen in `[eckigen Klammern]`.

**Verantwortlicher:** [Name des Vereins / Stammes], [Anschrift], vertreten durch [Vorstand / Stammesführung]
**Ansprechperson Datenschutz:** [Name, E-Mail] · **Datenschutzbeauftragte/r:** [falls benannt]
**Stand:** [Datum]

## 1. Mitgliederverwaltung

| | |
|---|---|
| Zweck | Verwaltung der Mitgliedschaft, Gruppenarbeit, Kontakt zu Mitgliedern und Eltern |
| Rechtsgrundlage | Art. 6 Abs. 1 lit. b DSGVO (Mitgliedschaft), lit. f (Kontakt zu Eltern) |
| Betroffene | Mitglieder (auch Kinder und Jugendliche), Erziehungsberechtigte, Leitende |
| Daten | Name, Geburtsdatum, Anschrift, Telefon, E-Mail, Mitgliedsnummer, Ein- und Austritt, Gruppen, Haushalt, Halstücher, Teilnahme |
| Empfänger | Mitgliederverwaltung, Leitende der eigenen Gruppen, Stammesführung |
| Löschung | [z. B. 3 Jahre nach Austritt, außer Daten für die Chronik mit Einwilligung] |

## 2. Gesundheitsdaten und Notfallkontakte

| | |
|---|---|
| Zweck | Sicherheit und Betreuung bei Gruppenstunden, Fahrten und Lagern |
| Rechtsgrundlage | Art. 9 Abs. 2 lit. a DSGVO (ausdrückliche Einwilligung, bei Kindern unter 16 der Eltern) |
| Daten | Allergien, Medikamente, Ernährung, Schwimmfähigkeit, Krankenversicherung, [weitere Felder], Notfallkontakte |
| Empfänger | Familie, Leitende der Gruppen der Person, Rollen mit dem Recht „Gesundheit lesen“, Personen mit dem Fahrtenrecht eines Termins (nur dessen Teilnehmende, bis 7 Tage nach dem Ende) |
| Schutz | verschlüsselt gespeichert (AES-256-GCM, Schlüssel nur beim Server-Dienst); Lesen der verschlüsselten Angaben protokolliert, Notfallkontakte nicht einzeln |
| Löschung | [3] Monate nach Austritt (Einstellung „Aufbewahrung“), bei Widerruf sofort |

## 3. Beiträge und Lastschriften

| | |
|---|---|
| Zweck | Einzug der Mitgliedsbeiträge per SEPA-Lastschrift |
| Rechtsgrundlage | Art. 6 Abs. 1 lit. b DSGVO (Mitgliedschaft), lit. c (Aufbewahrungspflichten) |
| Daten | Kontoinhaber, IBAN, BIC, Mandatsreferenz und -datum, Beiträge, Lastschriftdateien |
| Empfänger | Rollen mit dem Recht „Bankdaten“ (Kasse, Administration), die Familie selbst, die Bank des Vereins |
| Schutz | Bankdaten und Lastschriftdateien verschlüsselt, Zugriffe protokolliert |
| Löschung | Bankdaten [14] Monate nach Austritt und letztem Einzug; Buchungsbelege nach § 147 AO |

## 4. Anmeldungen zu Terminen

| | |
|---|---|
| Zweck | Anmeldung zu Fahrten, Lagern und Aktionen (auch für Nicht-Mitglieder), Planung |
| Rechtsgrundlage | Art. 6 Abs. 1 lit. b DSGVO; Ernährung/Allergien: Art. 9 Abs. 2 lit. a (Einwilligung im Formular, mit Zeitpunkt gespeichert) |
| Daten | Teilnehmende (Name, Geburtsdatum, Ernährung, Allergien, eigene Fragen), Kontakt (Name, E-Mail, Telefon), gezeichnete Unterschrift (verschlüsselt), Bezahlt, Anwesenheit; Angaben über Dritte (von anderen angemeldete Personen, Art. 14) |
| Empfänger | Verantwortliche des Termins |
| Löschung | Ernährung, Allergien und Antworten [3] Monate nach dem Termin |

## 5. Fotos, Chronik, Live-Feed

| | |
|---|---|
| Zweck | Dokumentation der Gruppenarbeit, Chronik, Information der Eltern während Fahrten |
| Rechtsgrundlage | Art. 6 Abs. 1 lit. a DSGVO (Fotoerlaubnis je Person); intern lit. f |
| Daten | Fotos, Markierungen von Personen, Beiträge und Likes im Live-Feed |
| Empfänger | Mitglieder; öffentlich nur Fotos, auf denen ausschließlich Personen mit Fotoerlaubnis markiert sind |
| Löschung | bei Widerruf der Erlaubnis nicht mehr öffentlich; [Fotos nach … Jahren prüfen] |

## 5a. Dokumente je Mitglied, Fundsachen, Ankündigungen

| | |
|---|---|
| Zweck | Führungszeugnisse, Verträge und Bescheinigungen ablegen; Fundsachen zuordnen; Mitglieder informieren |
| Rechtsgrundlage | Art. 6 Abs. 1 lit. b, c, f DSGVO (Dokumente: gesetzliche Nachweise, z. B. § 72a SGB VIII) |
| Daten | Dokumente (verschlüsselt, Zugriffe protokolliert), Dokument-Tags, Fundsachen mit Foto, Ankündigungen |
| Empfänger | Rollen mit dem Recht „Dokumente“; Fundsachen und Ankündigungen: berechtigte Mitglieder |
| Löschung | Dokumente [6 Monate] nach Austritt (Einstellung „Aufbewahrung“); Fundsachen nach Erledigung |

## 6. Rundmails und Benachrichtigungen

| | |
|---|---|
| Zweck | Information der Mitglieder und Eltern |
| Rechtsgrundlage | Art. 6 Abs. 1 lit. b, f DSGVO; Abmeldung jederzeit (Mein Konto) |
| Daten | E-Mail-Adressen, Push-Abonnements der Geräte (Browser-Endpunkt) |
| Empfänger | Mailserver [IONOS], Push-Dienste der Browserhersteller (nur Titel und Link) |
| Übermittlung in Drittländer | Push-Dienste der Browserhersteller (z. B. USA, Standardvertragsklauseln bzw. Angemessenheitsbeschluss des Anbieters) |

## 7. Zugänge und Protokoll

| | |
|---|---|
| Zweck | Anmeldung, Rechteverwaltung, Nachvollziehbarkeit und Sicherheit |
| Rechtsgrundlage | Art. 6 Abs. 1 lit. b, f DSGVO; Art. 5 Abs. 2, Art. 32 |
| Daten | Login (E-Mail, Name, Passwort-Hash, zweiter Faktor) in Authentik, das auch andere Anwendungen des Stammes nutzen; Protokoll der Aktionen (ohne Gesundheits- und Bankwerte); Server-Protokolle mit IP-Adressen ([30] Tage); Speicherung im Browser (§ 25 Abs. 2 TDDDG, nur erforderliche Einstellungen) |
| Empfänger | Administration |
| Löschung | Protokoll nach 365 Tagen; Login auf Antrag bzw. nach Austritt |

## 8. Adresssuche

| | |
|---|---|
| Zweck | Orte von Terminen finden |
| Rechtsgrundlage | Art. 6 Abs. 1 lit. f DSGVO |
| Daten | Suchtext (ohne Personenbezug), über den eigenen Server an Photon (komoot) |
| Empfänger | komoot GmbH (Photon-Dienst, Deutschland) |
| Übermittlung in Drittländer | keine |

## Übermittlung in Drittländer (Art. 30 Abs. 1 lit. e)

Nur Push-Dienste der Browserhersteller (siehe 6.) und, falls genutzt, Google Drive als Dateispeicher. [Sonst keine.]

## Auftragsverarbeiter (Art. 28)

| Dienstleister | Leistung | Vertrag |
|---|---|---|
| [Hetzner Online GmbH] | Server (Rechenzentrum in Deutschland) | [AV-Vertrag: bei Hetzner im Kundenkonto aktiv abschließen!] |
| [IONOS SE] | E-Mail-Versand | [seit 19.07.2022 Teil der Bedingungen; ältere Verträge im Konto abschließen] |
| [Betreiber des Backup-Speichers] | verschlüsselte Backups | [AV-Vertrag / eigene Infrastruktur] |
| [Google, nur bei Drive-Speicher] | Dateispeicher | [AV-Vertrag, Drittland: Angemessenheitsbeschluss / SCC] |

## Technische und organisatorische Maßnahmen (Art. 32)

- Verschlüsselte Übertragung (HTTPS, HSTS); Zugriffe nur nach Anmeldung, Rechte je Rolle und Gruppe (Row-Level-Security)
- Gesundheits- und Bankdaten verschlüsselt (AES-256-GCM); Schlüssel getrennt von der Datenbank, Kopie [im Passwortmanager des Vorstands]
- Protokoll aller Aktionen und aller Zugriffe auf Gesundheits- und Bankdaten (ohne die Werte), 365 Tage
- Tägliche verschlüsselte Backups (restic), Wiederherstellung [zuletzt getestet am …]
- Zwei-Faktor-Anmeldung für Rollen mit Zugriff auf vertrauliche Daten [empfohlen / verpflichtend]
- Löschfristen in der App eingestellt (Verwaltung → Datenschutz)
- Verpflichtung der Leitenden und Funktionsträger auf Vertraulichkeit [am …]
