# Betrieb

Das SMS läuft als Docker-Compose-Stack auf einem eigenen Server, hinter einem Reverse Proxy (z. B. Caddy), mit
[Authentik](https://goauthentik.io) als einziger Anmeldung.

```mermaid
flowchart LR
  B[Browser] -- PKCE --> A[Authentik]
  B -- Access Token --> C[Caddy]
  C -->|/rest/v1| R[PostgREST]
  C -->|/realtime/v1| RT[Realtime]
  C -->|/storage/v1| S[Storage]
  C -->|/api| API[sms-api]
  R --> DB[(Postgres mit RLS)]
  RT --> DB
  S --> DB
  API --> DB
  S --> G[rclone-Gateway] --> F[(Dateien: lokal, S3, Nextcloud, Drive)]
```

- [Installation](installation.md): Stack aufsetzen, Authentik koppeln, Reverse Proxy.
- [Konfiguration](konfiguration.md): `sms.config.yaml` und `.env`.
- [Updates und Backups](updates.md): neue Versionen einspielen, sichern, zurückrollen.
- [Schlüssel und Verschlüsselung](schluessel.md): `DATA_KEY`, Rotation, `seal`.

Der Stack braucht im Leerlauf etwa 0,5 GB Arbeitsspeicher. Mehrere Installationen (z. B. Test und Produktion) laufen mit
eigenen Ports, Datenbanken und Authentik-Providern nebeneinander auf einem Host.
