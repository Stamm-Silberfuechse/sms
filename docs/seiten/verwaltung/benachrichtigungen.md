# Benachrichtigungen

Unter **Verwaltung → Benachrichtigungen** legst du fest, wer bei welchem Ereignis Bescheid bekommt. Ein solcher Eintrag heißt
**Hook**: Bereich und Ereignis (z. B. „Anmeldungen zu Terminen: neue Anmeldung“) und die Empfänger*innen.

## Ein Weg für alles

- Jede Person bekommt pro Ereignis **genau eine** Benachrichtigung in ihr **Benachrichtigungs-Center** (Menü mit den drei Punkten oben rechts → „Benachrichtigungen“),
  auch wenn mehrere Hooks auf sie passen. Die Notizen aller passenden Hooks stehen dann in dieser einen Benachrichtigung.
- Ob sie zusätzlich als **Push** aufs Handy oder als **E-Mail** kommt, entscheidet jede Person selbst in
  [Mein Konto](../nutzung/konto.md). Der Hook hat dafür keine Einstellung mehr.
- Wer das Ereignis selbst auslöst, bekommt nichts.
- Manche Benachrichtigungen kommen immer, auch ohne Hook: Freigaben (Rundmails, Buchungen, Auslagen) an alle, die freigeben dürfen,
  neue Registrierungen an alle, die Zugänge freischalten dürfen, Rückmeldungen zu eigenen Auslagen und Buchungen und neue Beiträge im
  Live-Feed an die Familien. Wer davon schon eine bekommt, bekommt durch einen Hook keine zweite.

## Empfänger*innen

- **Ersteller*in:** wer das Ding angelegt hat (bei Anmeldungen: wer angemeldet hat).
- **Wer es ausgelöst hat:** die Person der letzten Bearbeitung. Nützlich zusammen mit Rollen; die auslösende Person selbst bekommt
  trotzdem nichts.
- **Mitglieder dieser Rollen:** alle mit dieser Rolle.

!!! info "Niemand erfährt mehr, als er sehen darf"
    Eine Benachrichtigung bekommt nur, wer das Ding in der App auch sehen darf: Die App prüft das für jede Person mit deren eigenen
    Rechten. Fehlt einer Rolle das Recht für den Bereich (z. B. `registrations.read` für Anmeldungen), zeigt der Dialog einen
    Hinweis: Ihre Mitglieder bekommen die Benachrichtigung dann nur für Dinge, die sie trotzdem sehen (etwa Anmeldungen ihrer eigenen
    Gruppe), und nie für Gelöschtes. Gesundheits- und Bankdaten, Dateinamen von Dokumenten und das Ergebnis eines Führungszeugnisses
    stehen nie in einer Benachrichtigung; Personen erscheinen nur mit Vornamen und Anfangsbuchstaben.

## Ereignisse

| Bereich | Ereignisse |
|---|---|
| Fundsachen | angelegt, geändert, abgeholt, archiviert, gelöscht, jemand meldet sich als Besitzer*in |
| Termine | angelegt, Titel/Zeit/Ort/Beschreibung geändert, gelöscht (nur einzelne Termine, nicht die Termine einer Reihe) |
| Anmeldungen zu Terminen | neue Anmeldung, Abmeldung, als bezahlt markiert |
| Zugänge | neue Registrierung wartet auf Freischaltung, Einladung angenommen, gesperrt oder abgelehnt |
| Rundmails | wartet auf Freigabe, freigegeben, zurückgewiesen, verschickt, Versand fehlgeschlagen |
| Kassenbuch | Buchung wartet auf Freigabe, freigegeben, zurückgewiesen |
| Auslagen | eingereicht, geprüft, genehmigt, abgelehnt, erstattet |
| Beiträge und Lastschriften | Lastschrift-Datei erstellt, rückgängig gemacht |
| Fotos | Galerie angelegt, neue Fotos (zusammengefasst je Galerie), veröffentlicht, gelöscht |
| Live-Feed | neuer Beitrag |
| Feedback | neues Feedback, Status geändert |
| Ankündigungen | neue Ankündigung |
| Dokumente | hochgeladen, gelöscht, Führungszeugnis eingesehen |
| Mitglieder | angelegt, Stammdaten geändert, Status geändert, gelöscht |
| Gruppen | Mitglied aufgenommen, ausgetragen |
| Anwesenheit | eingetragen (zusammengefasst je Termin) |
| Auszeichnungen | verliehen |

## Testen und abschalten

Über das Menü eines Hooks löst **Test auslösen** eine Probe-Benachrichtigung aus; du bekommst sie dabei selbst auch. Der Schalter
**Aktiv** stellt einen Hook ab, ohne ihn zu löschen.
