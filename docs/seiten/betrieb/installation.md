# Installation

!!! note "Voraussetzungen"
    Ein Linux-Server mit Docker und Docker Compose, eine Domain, ein Reverse Proxy mit TLS (z. B. Caddy) und eine
    Authentik-Instanz. Python 3 für die Verwaltungsskripte.

## 1. Code holen

```sh
git clone https://github.com/Stamm-Silberfuechse/sms.git
cd sms/deploy
```

## 2. Authentik

Lege in Authentik einen OAuth2/OIDC-Provider mit Anwendung an:

- öffentlicher Client mit PKCE, `sub_mode: user_uuid`,
- Scopes `openid email profile offline_access` und ein eigener Scope **`supabase`**, dessen Mapping
  `{"role": "authenticated"}` und die Rollen der Person (`sms`) liefert,
- ein **eigenes Signaturschlüsselpaar** für diese Installation.

Beispiele als Blueprints stehen im Repository (`deploy/authentik/`). Außerdem braucht das SMS ein Dienstkonto in Authentik
(`provision` legt es an) sowie Flows für Einladung und Registrierung.

## 3. Geheimnisse erzeugen

```sh
python3 generate-env.py --issuer https://<authentik>/application/o/<slug>/ --public-url https://<sms-domain>
```

Das schreibt `.env` (Rechte 600) mit allen Schlüsseln und Passwörtern. Ein späterer Aufruf ohne Argumente behält alles und
ergänzt nur, was fehlt.

## 4. Starten und Datenbank einrichten

```sh
docker compose up -d
python3 sms-admin.py migrate
python3 sms-admin.py test      # Zugriffstests (pgTAP), werden zurückgerollt
```

## 5. Organisation anlegen

```sh
cp sms.config.example.yaml sms.config.yaml   # anpassen, siehe Konfiguration
AUTHENTIK_ADMIN_TOKEN=… python3 sms-admin.py provision --check
AUTHENTIK_ADMIN_TOKEN=… python3 sms-admin.py provision
```

Vorhandene Daten lassen sich im Format `sms-import/1` einlesen (`sms-admin.py import DATEI`, siehe `deploy/IMPORT.md`).

## 6. App bauen und Reverse Proxy

```sh
./build-frontend.sh /srv/sms      # baut die App in einem Container und veröffentlicht sie atomar
sh ./build-api.sh && docker compose up -d api
```

Caddy (gleiche Domain wie die App):

```caddy
sms.example.org {
  handle_path /rest/v1/*         { reverse_proxy 127.0.0.1:8130 }
  handle_path /storage/v1/*      { reverse_proxy 127.0.0.1:8132 { header_up X-Forwarded-Prefix /storage/v1 } }
  handle_path /realtime/v1/api/* { rewrite * /api{uri}    reverse_proxy 127.0.0.1:8131 { header_up Host realtime-sms } }
  handle_path /realtime/v1/*     { rewrite * /socket{uri} reverse_proxy 127.0.0.1:8131 { header_up Host realtime-sms } }
  handle /api/*                  { reverse_proxy 127.0.0.1:8133 }
  handle {
    root * /srv/sms
    try_files {path} /index.html
    file_server
  }
}
```

Realtime liest seinen Mandanten aus dem ersten Teil des Host-Headers, daher `realtime-…`.

Ausführlich und mit allen Fallstricken: [`deploy/README.md`](https://github.com/Stamm-Silberfuechse/sms/blob/main/deploy/README.md).
