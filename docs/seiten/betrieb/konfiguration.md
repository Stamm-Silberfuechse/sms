# Konfiguration

Eine Installation hat zwei Dateien, die nicht ins Repository gehören:

| Datei | Inhalt | Wer schreibt sie |
|---|---|---|
| `deploy/.env` | Ports, Adressen, alle Geheimnisse (Datenbank, JWT, `DATA_KEY`, `SETTINGS_KEY`, VAPID, Realtime) | `generate-env.py`, `provision` |
| `deploy/sms.config.yaml` | Organisationen mit Rollen, Gruppenarten, Feldern, Kalendern, Farben, Halstüchern; Plattform-Einstellungen | du (Vorlage `sms.config.example.yaml`) |

## sms.config.yaml

```yaml
platform:
  title: SMS
  public_url: https://sms.example.org
  deployment:
    name: sms
    stage: production            # development, staging oder production
  authentik:
    url: https://auth.example.org
    client_id: sms
    access_group: "SMS Nutzer"   # wer die App öffnen darf (zusätzlich Superuser)
organizations:
  - slug: beispielstamm          # klein, steht in Adressen und im Token
    name: Pfadfinderstamm Beispiel
    short_name: Beispielstamm
    roles:
      - key: leitung
        name: Stammesleitung
        permissions: [org.admin, persons.write, groups.write, events.write]
      - key: kasse
        name: Kasse
        permissions: [persons.read, bank.write, fees.write, ledger.write]
    fields:                      # eigene Felder je Abschnitt: general, health, bank
      general:
        - { key: swimmer, label: kann schwimmen, type: boolean }
      bank:
        - { key: iban, label: IBAN, required: true }
```

Die vollständige, kommentierte Vorlage ist
[`deploy/sms.config.example.yaml`](https://github.com/Stamm-Silberfuechse/sms/blob/main/deploy/sms.config.example.yaml).

`sms-admin.py provision` legt Organisationen, Rollen (als Authentik-Gruppen), Felder und Kalender an oder gleicht sie an. Der
Aufruf ist wiederholbar; was in der App ergänzt wurde, bleibt. Erst `--check` zeigt, was passieren würde.

!!! tip "Bezeichnungen"
    Feldbezeichnungen und Rollennamen stehen in dieser Datei bzw. werden in der App geändert. Wähle sie genderneutral
    („kann schwimmen“, „Kasse“, „Stammesleitung“).

## Wichtige Werte in `.env`

| Schlüssel | Bedeutung |
|---|---|
| `PUBLIC_URL` | Adresse der App |
| `DATA_KEY` | Schlüssel für verschlüsselte Daten – **Kopie außerhalb des Servers aufbewahren** |
| `DATA_KEY_OLD` | frühere Schlüssel (Komma-getrennt), bis `seal` alles umgestellt hat |
| `SETTINGS_KEY` | Schlüssel für gespeicherte Zugangsdaten (SMTP, Speicher) |
| `MAIL_DRY_RUN` | `true`: Mails werden nur protokolliert, nicht versendet |
| `SMTP_*` | Rückfall-Mailserver, falls die Organisation keinen eigenen eingetragen hat (auch bei gespeicherten Einstellungen ohne Server). Mit Anmeldename, aber ohne Passwort gilt er als unvollständig und läuft im Testmodus (dann muss die Organisation ihren Mailserver in der App eintragen). |
| `STORAGE_BACKEND` | `file` (lokales Volume) oder über das Gateway; das Speicherziel wird dann in der App gewählt |
| `AUTHENTIK_API_TOKEN` | Token des Dienstkontos (schreibt `provision`) |

Geheimnisse niemals ausgeben, kopieren oder einchecken.
