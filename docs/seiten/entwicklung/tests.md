# Tests und Checks

| Was | Befehl | Wo |
|---|---|---|
| Lint, Typen, Unit-Tests, API-Tests | `scripts/check.sh` | alles in Containern |
| Zugriffstests der Datenbank (pgTAP) | `python3 deploy/sms-admin.py test` | laufende Datenbank, alles wird zurückgerollt |
| Browsertests (Playwright) | `AUTHENTIK_ADMIN_TOKEN=… e2e/run.sh [spec …]` | Entwicklungsinstallation |

- **ESLint** (App, sms-api, Browsertests) und **ruff** (Python) laufen auch im Pre-Commit-Hook:
  `git config core.hooksPath .githooks`. Warnungen zählen als Fehler.
- Die **Browsertests** legen eigene Test-Zugänge (`sms-e2e-*@example.invalid`) an und entfernen sie wieder. Sie laufen nur
  gegen eine Installation mit `stage: development`.
- Die **CI** (GitHub Actions) führt `check.sh` und die Datenbanktests in einem Wegwerf-Stack aus.

## Doku bauen

```sh
deploy/build-docs.sh /pfad/zum/webroot
# oder lokal mit Vorschau:
docker run --rm -p 8000:8000 -v "$PWD/docs:/docs" squidfunk/mkdocs-material:9.7.1 serve -a 0.0.0.0:8000
```
