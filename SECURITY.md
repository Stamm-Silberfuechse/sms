# Sicherheit

## Sicherheitslücke melden

Bitte melde Sicherheitslücken **nicht** als öffentliches Issue, sondern vertraulich über GitHub:
**Security → Report a vulnerability** in diesem Repository (private Meldung, nur für die Betreuenden sichtbar).

Schreibe bitte, was du gefunden hast, wie man es nachstellt und welche Version betroffen ist. Gib keine echten
personenbezogenen Daten weiter; Beispieldaten genügen. Wir antworten in der Regel innerhalb weniger Tage, melden uns
mit einer Einschätzung und halten dich über die Behebung auf dem Laufenden. Sobald ein Update verfügbar ist, nennen wir
die Meldung auf Wunsch im Änderungsprotokoll.

## Unterstützte Versionen

Es gibt nur den jeweils neuesten Stand von `main` und das neueste Release. Ältere Versionen erhalten keine Korrekturen.

## Was wir tun

- Gesundheits- und Bankdaten sind verschlüsselt gespeichert (`docs/privacy.md`).
- Abhängigkeiten werden wöchentlich über Dependabot geprüft; GitHub scannt das Repository auf Geheimnisse.
- Zugangsdaten gehören nie in dieses Repository (`.env`-Dateien sind ausgeschlossen).
