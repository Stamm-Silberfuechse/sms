# Updates und Backups

## Versionen

Versionen heißen `<Jahr>.<Monat>.<Tag>+<n>` (z. B. `2026.12.22+3`); App und Server eines Commits tragen dieselbe Nummer. Die
Änderungen jeder Version stehen im [Änderungsprotokoll](https://github.com/Stamm-Silberfuechse/sms/blob/main/CHANGELOG.md) und in
der App unter **Änderungen**.

## Update einer Installation aus einem Release-Paket

```sh
./sms-update status                 # installierte und neueste Version
./sms-update update                 # auf die neueste Version
./sms-update update 2026.12.27+1    # eine bestimmte Version
./sms-update rollback               # zurück zur Version vor dem letzten Update
```

`sms-update update` macht der Reihe nach:

1. lädt das Paket und prüft die Prüfsumme; eine ältere Version als die installierte lehnt es ab,
2. sichert die Datenbank nach `backups/` (die letzten zehn bleiben),
3. ersetzt die Dateien des Pakets; `.env`, `sms.config.yaml` und `secrets/` bleiben unberührt, fehlende Schlüssel in `.env` werden ergänzt,
4. holt die Images, startet die Dienste neu, spielt die Migrationen ein und stellt verschlüsselte Werte auf das aktuelle Format um,
5. veröffentlicht die App und prüft, ob sms-api in der neuen Version antwortet.

Schlägt ein Schritt fehl, laufen wieder die Dateien und Dienste der alten Version, und das Skript nennt den Befehl, mit dem
sich die Sicherung einspielen lässt. Auch `rollback` setzt die Datenbank nie von selbst zurück; neue Migrationen sind so
gebaut, dass die vorige Version mit ihnen weiterläuft.

## Update einer Installation aus einem Git-Checkout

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

- `deploy/` (bzw. das Verzeichnis der Installation) mit `.env` und `sms.config.yaml` (stehen in keinem Repository), bei einer Installation aus einem Paket auch `backups/`,
- ein Dump der Datenbank (`pg_dumpall`),
- die Dateien (Volume des Speichers, falls lokal).

Wir nutzen dafür [Backrest](https://github.com/garethgeorge/backrest) (restic) mit einem Pre-Hook für den Dump. Prüfe ab und zu
eine Wiederherstellung.

!!! danger "Ohne DATA_KEY sind die verschlüsselten Daten verloren"
    Eine Sicherung der Datenbank ohne den passenden `DATA_KEY` enthält Gesundheits- und Bankdaten nur als unlesbares Chiffrat.
