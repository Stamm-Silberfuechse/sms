# Entwicklung

Das SMS ist freie Software unter der [EUPL-1.2](https://github.com/Stamm-Silberfuechse/sms/blob/main/LICENSE). Quelltext,
Issues und Pull Requests liegen auf [GitHub](https://github.com/Stamm-Silberfuechse/sms).

| Pfad | Inhalt |
|---|---|
| `src/` | die App: Vue 3, Vuetify 4, Pinia, TypeScript; Oberfläche auf Deutsch |
| `deploy/` | Stack (`compose.yaml`), Migrationen und Datenbanktests, `sms-admin.py`, Build-Skripte |
| `deploy/api/` | sms-api (Node.js/Fastify): Mails, Verschlüsselung, Authentik, Dateien, SEPA |
| `e2e/` | Browsertests (Playwright) |
| `docs/` | diese Dokumentation (`mkdocs.yml`, `seiten/`) und interne Notizen (`plans/`, `privacy/`) |

- [Architektur](architektur.md)
- [Tests und Checks](tests.md)
- [Mitmachen](mitmachen.md)
