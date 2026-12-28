# Mails

Unter **Mails** schreiben berechtigte Personen Rundmails an Gruppen, Eltern oder einzelne Adressen.

1. **Entwurf:** Betreff, Text (mit Formatierung), Absendeadresse, Empfangsgruppen, Vorlage.
2. **Freigabe:** Eine zweite Person mit dem Recht `mails.approve` gibt die Mail frei. Danach lassen sich Empfänger*innen und
   Inhalt nicht mehr ändern.
3. **Versand:** Alle Adressen stehen in Bcc. Versendete Mails bleiben mit allen Angaben und der gerenderten Mail sichtbar.

Vorlagen (MJML) verwaltet die Administration unter **Verwaltung → Mailvorlagen**. Die eingebaute Vorlage hat eine helle und eine
dunkle Fassung: Mailprogramme im dunklen Modus (Apple Mail, iOS, Outlook) zeigen die dunkle, die übrigen die helle. Die Vorschau
zeigt beide (Sonne/Mond). Eine eigene Vorlage bekommt eine dunkle Fassung mit `<meta name="color-scheme" content="light dark">`
in `<mj-raw>` und Regeln in `<mj-style>` unter `@media (prefers-color-scheme: dark)` (mit `!important`, weil MJML Farben inline
setzt); `{{farbe_dunkel}}` ist die Hauptfarbe für dunklen Grund. Kopieren der eingebauten Vorlage zeigt, wie es geht. Wer keine Rundmails mehr möchte, meldet sich
unter **Mein Konto** ab.
