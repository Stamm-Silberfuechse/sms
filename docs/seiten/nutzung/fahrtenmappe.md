# Fahrtenmappe (offline)

Auf Fahrten gibt es oft kein Netz. Die **Fahrtenmappe** legt die wichtigsten Daten der Teilnehmenden verschlüsselt auf dem
Handy der Leitung ab: Notfallkontakte, Erziehungsberechtigte, Gesundheit, Anmeldung, Fotoerlaubnis.

- Gespeichert wird sie nur mit einem **Passkey** des Geräts (WebAuthn mit PRF); ohne ihn lässt sie sich nicht öffnen. Geräte
  ohne diese Funktion können keine Fahrtenmappe speichern.
- Gesperrt ist nichts lesbar. Zum Öffnen braucht es den Passkey, auch offline.
- Jeder Download steht im Protokoll. Unter **Mein Konto** lässt sich eine Fahrtenmappe widerrufen; das Gerät löscht sie dann.
- Was offline geändert wird (Anwesenheit, Vorfälle), wird gesendet, sobald wieder Netz da ist.
