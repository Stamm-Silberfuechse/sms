# Updates und Backups

## Versionen

Versionen heißen `<Jahr>.<Monat>.<Tag>+<n>` (z. B. `2026.12.22+3`); App und Server eines Commits tragen dieselbe Nummer. Die
Änderungen jeder Version stehen im [Änderungsprotokoll](https://github.com/Stamm-Silberfuechse/sms/blob/main/CHANGELOG.md) und in
der App unter **Änderungen**.

## Update einspielen

```sh
cd deploy && ./update.sh            # neuester Stand des Zweigs
cd deploy && ./update.sh v2026.12.22+3   # eine bestimmte Version
```

`update.sh` macht der Reihe nach:

1. Sicherung der Datenbank nach `~/backups/<installation>/` (die letzten zehn bleiben),
2. Code holen, sms-api bauen, Dienste aktualisieren (fehlende Schlüssel in `.env` werden ergänzt),
3. Migrationen einspielen und verschlüsselte Werte auf das aktuelle Format umstellen (`sms-admin.py seal`),
4. App bauen und veröffentlichen, zum Schluss prüfen, ob die API antwortet.

**Zurückrollen:** alte Version auschecken, die Sicherung einspielen, `update.sh` erneut ausführen.

## Backups

Zu sichern sind:

- `deploy/` mit `.env` und `sms.config.yaml` (stehen in keinem Repository),
- ein Dump der Datenbank (`pg_dumpall`),
- die Dateien (Volume des Speichers, falls lokal).

Wir nutzen dafür [Backrest](https://github.com/garethgeorge/backrest) (restic) mit einem Pre-Hook für den Dump. Prüfe ab und zu
eine Wiederherstellung.

!!! danger "Ohne DATA_KEY sind die verschlüsselten Daten verloren"
    Eine Sicherung der Datenbank ohne den passenden `DATA_KEY` enthält Gesundheits- und Bankdaten nur als unlesbares Chiffrat.
