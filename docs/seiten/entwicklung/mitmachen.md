# Mitmachen

Beiträge sind willkommen: Fehlermeldungen, Ideen, Code, Dokumentation.

## Ablauf

1. **Issue zuerst:** Beschreibe kurz, was du ändern möchtest (auf Deutsch, gern mit Bild).
2. **Branch** `<Nummer>-kurzer-name` von `main`.
3. **Pull Request** mit „Closes #Nummer“. Sichtbare Änderungen bekommen eine Zeile im
   [`CHANGELOG.md`](https://github.com/Stamm-Silberfuechse/sms/blob/main/CHANGELOG.md) unter „Unveröffentlicht“.
   Eine kurze Überschrift für die nächste Version darf hinter der Überschrift stehen (`## Unveröffentlicht · Google Kalender`),
   das Release übernimmt sie. `#123` verweist auf ein Issue dieses Repos, `sms-archiv#123` auf das Archiv aus der Zeit vor dem
   20.12.2026.
4. Checks müssen grün sein; gemergt wird per Squash.

## Stil

- Oberfläche und Meldungen auf **Deutsch**, mit „du“, **genderneutral** (neutrale Umschreibung, sonst Gendersternchen).
- Code-Kommentare auf Englisch; Kommentare erklären das Warum.
- Neue Rechte, Tabellen oder Funktionen bekommen pgTAP-Tests; sichtbare Abläufe einen Browsertest.

## Sicherheitslücken

Bitte **nicht** öffentlich melden, sondern vertraulich über GitHub (Private vulnerability reporting), siehe
[SECURITY.md](https://github.com/Stamm-Silberfuechse/sms/blob/main/SECURITY.md).
