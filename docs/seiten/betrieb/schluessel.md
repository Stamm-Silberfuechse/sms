# Schlüssel und Verschlüsselung

## Was verschlüsselt wird

sms-api verschlüsselt mit AES-256-GCM, bevor etwas in die Datenbank geht: Gesundheits- und Bankdaten, Ernährung, Allergien und
Antworten von Anmeldungen, Unterschriften, Vorfälle der Fahrtenmappe, SEPA-Dateien und Dateien an Mitgliedern. Die Datenbank
sieht den Schlüssel nie und lehnt Klartext in diesen Spalten ab.

## Format v2

Gespeicherte Werte sehen so aus: `enc:v2:<Schlüssel-ID>:<Base64>`.

- Aus `DATA_KEY` wird mit HKDF-SHA256 **je Zweck und Organisation** ein eigener Schlüssel abgeleitet.
- Die authentifizierten Daten binden jeden Wert an Organisation, Bereich, Feld und **Datensatz** (z. B. die Person). Ein Wert,
  der in eine andere Zeile kopiert wird, lässt sich nicht mehr öffnen.
- In diese Spalten schreibt nur der Server; direkte Schreibversuche über die Datenbank-API werden abgelehnt.

Werte im älteren Format `enc:v1` bleiben lesbar und werden von `sms-admin.py seal` umgestellt (läuft bei jedem `update.sh`).

## Schlüssel wechseln

1. Neuen Schlüssel als `DATA_KEY` eintragen, den alten in `DATA_KEY_OLD` (mehrere mit Komma).
2. sms-api neu starten.
3. `python3 sms-admin.py seal` verschlüsselt alles mit dem neuen Schlüssel neu.
4. Wenn `seal` nichts mehr findet, den alten Schlüssel aus `DATA_KEY_OLD` entfernen.

Gespeicherte Zugangsdaten (SMTP-Passwort, Speicher) nutzen `SETTINGS_KEY` und sind ebenso an ihren Ort gebunden.

!!! warning "Kopie außerhalb des Servers"
    Bewahre `DATA_KEY` und `SETTINGS_KEY` an einem sicheren Ort außerhalb des Servers auf. Ohne sie lassen sich die Daten aus
    einer Sicherung nicht wiederherstellen.
