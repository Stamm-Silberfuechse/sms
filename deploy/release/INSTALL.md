# SMS aus einem Release-Paket

Dieses Paket enthält alles, was ein Server außer Docker (mit Compose) und Python 3 mit PyYAML (`python3-yaml`) braucht:
den Compose-Stack, die Datenbank-Migrationen, die fertig gebaute App und die Verwaltungsskripte. sms-api kommt als Image aus
`ghcr.io/stamm-silberfuechse/sms-api`, festgelegt per Digest.

Ausführlich: https://docs.sms.stamm-silberfuechse.de/betrieb/installation/

## Neu installieren

```sh
mkdir -p /opt/sms && cd /opt/sms
curl -fsSLO https://github.com/Stamm-Silberfuechse/sms/releases/latest/download/sms-update
python3 sms-update install \
  --issuer https://auth.example.org/application/o/sms/ \
  --public-url https://sms.example.org \
  --site-dir /srv/sms            # hier liefert der Webserver die App aus
#  --project sms --port-base 8130   (Name des Compose-Projekts, Ports REST/Realtime/Storage/API/DB ab 8130)
```

Danach:

1. `sms.config.yaml` anpassen (Organisation, Rollen, Authentik), dann
   `AUTHENTIK_ADMIN_TOKEN=… python3 sms-admin.py provision`, `docker compose up -d api` und `./sms-update app`.
2. Den Webserver-Block eintragen (Beispiel für Caddy in der Dokumentation, Ports aus `.env`).

## Aktualisieren

```sh
./sms-update status            # installierte und neueste Version
./sms-update update            # auf die neueste Version
./sms-update update 2026.12.27+1
```

Ein Update sichert zuerst die Datenbank nach `backups/`, ersetzt dann die Dateien des Pakets (nie `.env`,
`sms.config.yaml`, `secrets/`), holt die Images, startet die Dienste neu, spielt die Migrationen ein, veröffentlicht die App
und prüft, ob sms-api in der neuen Version antwortet. Schlägt etwas fehl, laufen wieder die Dateien und Dienste der alten
Version, und das Skript nennt den Befehl, mit dem sich die Sicherung einspielen lässt.

`./sms-update rollback` geht zur Version vor dem letzten Update zurück (Dateien und Dienste; die Datenbank nur von Hand
aus der Sicherung).

## Sichern

`.env` (mit `DATA_KEY`: ohne ihn sind Gesundheits- und Bankdaten verloren), `sms.config.yaml`, `backups/` und das Volume
mit den Dateien.
