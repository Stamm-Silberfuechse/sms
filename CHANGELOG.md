# Änderungen

## Unveröffentlicht

## 2026.12.31+3 – 31.12.2026 · Plus-Button in der Ecke

- Startseite: Der Plus-Button sitzt jetzt ganz unten rechts in der Ecke, unten mit demselben Abstand wie rechts. (#137)

## 2026.12.29+13 – 29.12.2026 · Zweiter Faktor, Mitgliedsnummer, Mailvorlagen dunkel

- Mitgliedsnummer: Das SMS vergibt sie selbst, sobald eine Person Mitglied wird (fortlaufend, eindeutig, positive Zahl), danach lässt sie sich nicht mehr ändern; im Dialog „Allgemein bearbeiten“ wird sie nur noch angezeigt. Der Import aus einem alten System übernimmt die bisherigen Nummern. (#132, #134)

- Mail-Einstellungen: Name und Adresse der Absender stehen jetzt in denselben Spalten wie die übrigen Felder, der Entfernen-Knopf sitzt im Adressfeld. Auf dem Handy trennt eine Linie die Paare. (#124)

- Protokoll: „Auf allen Geräten abmelden“ in Mein Konto steht jetzt im Protokoll (wer, wann, wie viele Sitzungen). (#123)

- Datenschutz: Auf der Mitgliedsseite löscht ein Papierkorb in der Karte „Gesundheit“ alle Gesundheitsangaben einer Person auf einmal, zum Beispiel nach einem Widerruf der Einwilligung. Die Notfallkontakte bleiben; im Protokoll steht „Gesundheitsangaben gelöscht“ ohne die Werte. (#122)

- Sicherheit: Gesundheits- und Bankdaten anderer Personen gibt es nur noch nach einer Anmeldung mit zweitem Faktor (zum Beispiel Authenticator-App); die eigenen und die der eigenen Familie bleiben ohne sichtbar. Fehlt er, bietet die App an, ihn unter Mein Konto einzurichten oder sich neu anzumelden. Betrifft auch Fahrtenmappe, Bankverbindung von Auslagen und SEPA-Datei. (#117)

- Mail: Sind unter Verwaltung → Organisation → Mail Einstellungen ohne Server gespeichert, verschickt das SMS jetzt über die Einstellungen des Servers, statt stillschweigend nichts zu verschicken. Die Seite warnt, solange Mails nur im Testmodus laufen, und beim Versenden eines Newsletters steht es schon im Bestätigungsdialog. (#110)

- Mailvorlagen: Die eingebaute Vorlage hat jetzt auch eine dunkle Fassung für Mailprogramme im dunklen Modus, mit der dunklen Hauptfarbe der Organisation (neuer Platzhalter `{{farbe_dunkel}}`). Die Vorschauen im Vorlagen-Editor und beim Newsletter lassen sich auf Hell oder Dunkel stellen. Eigene Vorlagen bleiben unverändert. (#114)

- Handy: Oben rechts steht jetzt die Lupe links und das Menü mit den drei Punkten ganz rechts. (#112)

- Oben rechts: Statt der Glocke öffnet ein Menü mit drei Punkten „Benachrichtigungen“ und „Feedback“; die Zahl der ungelesenen Benachrichtigungen steht am Menü. Der schwebende Feedback-Knopf unten rechts ist weg. (#106)

- Fundsachen und Chronik & Fotos: Suche und Filter stehen jetzt wie im Protokoll zusammen mit der Liste in einer Karte. (#105)

- Galerie: Datum und Ort stehen jetzt je in einer eigenen Zeile. (#101)

- Sicherheit: Bibliotheken des Servers aktualisiert (HTML- und CSS-Verarbeitung für Mailvorlagen, Mailversand). (#103)

## 2026.12.28+4 – 28.12.2026 · Impressum, Datenschutz und Doku aus dem SMS

- Dokumentation: Die Administration veröffentlicht das Handbuch der installierten Version jetzt selbst aus dem SMS (Verwaltung → Datenschutz → „Dokumentation veröffentlichen“), mit Impressum und Datenschutzerklärung aus ihren Angaben. Sind noch keine Adressen für Datenschutz und Impressum eingetragen, verlinkt das SMS danach die veröffentlichten Seiten. (#97)

- Impressum und Datenschutz: Anschrift, Kontakt, Vorstand, Dienstleister und die übrigen Angaben trägt die Administration jetzt unter Verwaltung → Datenschutz ein. Das SMS füllt damit die Vorlagen für Impressum und Datenschutzerklärung (Vorschau auf derselben Seite); fehlende Angaben bleiben gelb markiert. (#96)

- Impressum und Datenschutz: Die Anmeldeseite, Registrieren, Passwort vergessen, die Seite „kein Zugang“ und die Einstellungen verlinken jetzt Impressum und Datenschutzerklärung (Adressen unter Verwaltung → Datenschutz). Die Dokumentation veröffentlicht beide Seiten. (#89)

- Datenschutz: Technische Protokolle enthalten nur noch gekürzte IP-Adressen und keine Suchparameter, und sie werden laufend überschrieben (höchstens 30 MB je Dienst). (#88)

## 2026.12.27+7 – 27.12.2026 · Bankimport, Installation aus Releases

- Mein Konto und andere Seiten: Bereiche ohne Inhalt (z. B. Feedback, Website-Zustimmung, Fahrtenmappen) hinterlassen keine Lücken mehr. (#82)

- Kassenbuch, Bankimport: Unter Konten → Bankimport liest du Umsätze aus dem Online-Banking ein (CSV, CAMT.053, MT940). Schon importierte Zeilen werden erkannt. Jede Zeile verknüpfst du mit einer passenden Buchung, legst sie als Entwurf an oder ignorierst sie. Für Zahlungseingänge schlägt das SMS offene Beiträge und Teilnahmegebühren vor, und der Kontostand aus der Datei wird mit dem Kassenbuch abgeglichen. (#18)

- Installation aus Releases: Jedes Release bringt jetzt ein fertiges Paket mit (Compose-Stack, Migrationen, gebaute App) und das sms-api-Image auf GitHub. Auf einem Server richtet `sms-update install` damit eine neue Installation ein; `sms-update update` aktualisiert mit Sicherung, Migrationen und Prüfung und fällt bei einem Fehler von selbst auf die alte Version zurück. (#5)

## 2026.12.26+5 – 26.12.2026 · Videos im Feed, Cover, Hooks für alles

- Live-Feed: Beiträge können jetzt auch Videos enthalten (Knopf „Video“). Im Beitrag zeigt ein Abspielzeichen mit der Länge das Video, in der großen Ansicht läuft es; wie die Fotos landet es auch in der Galerie des Termins. (#71)

- Videos: Das Cover eines Videos wählst du jetzt selbst auf der Zeitleiste (Details → Bearbeiten). Kann dein Browser ein Video nicht abspielen (z. B. HEVC vom iPhone), schneidet der Server das Vorschaubild aus dem Video statt eines Platzhalters. (#70)

- Benachrichtigungen für alles: Unter Verwaltung → Benachrichtigungen lassen sich jetzt fast alle Ereignisse wählen (Anmeldungen und Abmeldungen, neue oder geänderte Termine, Registrierungen, Rundmails, Buchungen, Auslagen, Lastschriften, Fotos, Live-Feed, Feedback, Ankündigungen, Dokumente, Mitglieder, Gruppen, Anwesenheit, Auszeichnungen, Fundsachen). Jede Person bekommt pro Ereignis genau eine Benachrichtigung ins Benachrichtigungs-Center, und nur über Dinge, die sie sehen darf. Ob daraus zusätzlich ein Push oder eine E-Mail wird, stellst du in Mein Konto je Art selbst ein; E-Mails sind anfangs überall aus. (#63, #69)

- Videos in Galerien: Neben „Fotos hochladen“ lädst du Videos (MP4, MOV, WebM, bis 500 MB) unverändert hoch. Bricht die Verbindung ab, geht der Upload von selbst weiter; wählst du dasselbe Video später noch einmal, wird nur der Rest hochgeladen. Aufnahmezeit und Länge kommen aus der Datei, das Vorschaubild vom Anfang des Videos. Videos laufen in der Galerie und in öffentlichen Galerien und folgen denselben Regeln wie Fotos: Personen markieren (auf dem Vorschaubild), Freigabe und Fotoerlaubnis entscheiden, was öffentlich ist. (#4)

- Änderungen: Die Seite reicht jetzt bis zu den Anfängen des SMS zurück, jede Version hat eine kurze Überschrift, und die Nummern aus der Zeit vor dem Umzug führen ins Archiv. Im Browser-Tab steht „Änderungen“. (#62)

## 2026.12.23+10 – 23.12.2026 · Profilbild als Avatar, alte Google-Termine

- Profilbild als Avatar: Gehört ein Login zu genau einem Mitglied, zeigen Seitenleiste und Mein Konto dessen Profilbild; in Mein Konto lässt es sich über das Kamera-Symbol ändern. Familien-Logins und Logins ohne eigene Person behalten die Initialen. (#60)

- Google Kalender: Alte Termine aus früher genutzten Google-Kalendern lassen sich übernehmen (Verwaltung → Organisation → Kalender → „Alte Termine übernehmen“, mit Vorschau, nichts doppelt). Auch vergangene Termine werden jetzt in die geteilten Google-Kalender kopiert, und wird ein SMS-Kalender von Google getrennt, bleiben die Kopien dort stehen. Behoben: Ganztägige Termine waren in Google einen Tag zu lang. (#58)

## 2026.12.23+7 – 23.12.2026 · Google Kalender

- Google Kalender: Die Termine eines Kalenders lassen sich in einen Google-Kalender kopieren, den du teilen kannst (Verwaltung → Organisation → Kalender). Ein Google-Dienstkonto schreibt sie dort hinein; gepflegt wird nur im SMS, Änderungen kommen nach wenigen Sekunden an. Je Kalender lässt sich wählen, ob Ort und Beschreibung mitgehen oder nur Titel und Zeit. (#8)

## 2026.12.23+5 – 23.12.2026 · Kassenbuch übersichtlicher

- Kassenbuch übersichtlicher: acht Bereiche statt 17 Reiter. Vorlagen und Kategorien stehen unter Buchungen, Kontoauszüge unter Konten, Beitragsjahre und Lastschriften unter Beiträge, Kassensturz, Jahresabschluss und Kassenbericht unter Abschluss. Die Gläubigerdaten für Lastschriften trägst du jetzt beim Bankkonto ein (Konten → Konto bearbeiten); gibt es mehrere solche Konten, wählst du beim Erstellen einer Lastschrift eins, und beim Verbuchen ist es schon eingetragen. Vorhandene Gläubigerdaten werden beim Update zum ersten Bankkonto übernommen. (#53)

- Die Einführung geht die Seitenleiste von oben nach unten durch, statt zwischen den Einträgen zu springen. (#52)

- Bei eingeklappter Seitenleiste steht das Profilbild unten mittig, auf einer Linie mit den Symbolen darüber. (#51)

## 2026.12.23+1 – 23.12.2026 · Anmelden mit Google, Dokumentation, Datenschutz

- Anmelden mit Google (sobald die Installation es eingerichtet hat): neue Zugänge warten auf Freigabe, bestehende verbinden Google unter Mein Konto; ein Google-Konto wird nie automatisch mit einem anderen Zugang zusammengeführt. (#42)

- Dokumentation unter docs.sms.stamm-silberfuechse.de: Nutzung, Verwaltung, Betrieb und Entwicklung. (#44)

- Genderneutrale Texte: z. B. „Absendeadresse“ statt „Absender“, „Kosten je Person“, „Fotograf*in“, „Kontoinhaber*in“, „Anmeldename“; Meldungen von Server und Datenbank ebenso. (#40)

- Die Einführung blendet auf dem Desktop die Navigation nicht mehr aus, weder während der Tour noch danach. (#39)

- Rollentausch („Ansehen als …“) ist wieder schnell: Die Mitgliederliste lud als „Mitglied“ oder „Kassenwart“ bis zu 11 Sekunden und brach unter Last ab, jetzt unter einer halben. (#38)

- Auf dem Desktop stehen Brotkrumen, Seitentitel und Inhalt enger beieinander; der Inhalt beginnt weiter oben. (#41)

- Verschlüsselte Daten sind jetzt an ihren Datensatz gebunden (#12): Gesundheits- und Bankdaten an die Person, Ernährung, Allergien und Antworten an die Anmeldung; je Organisation und Zweck ein eigener Schlüssel. Ein Wert, der in einen anderen Datensatz kopiert wird, lässt sich nicht mehr öffnen, und in die verschlüsselten Felder schreibt nur noch der Server. Nach dem Update einmal `sms-admin.py seal` ausführen (stellt die vorhandenen Werte um).

- Live-Aktualisierung nur noch, wenn man angemeldet ist: Wer nicht angemeldet ist, bekommt keine Verbindung mehr und sieht damit auch nicht, wann etwas angelegt oder gelöscht wird. (#16)

- Lastschriften (Finanzen → Lastschriften): Zurücknehmen geht nur noch in den ersten 7 Tagen. Danach wird eine Lastschrift mit Grund als storniert vermerkt und bleibt erhalten (Aufbewahrungspflicht); eine im Kassenbuch verbuchte Lastschrift lässt sich nicht mehr zurücknehmen. Neue Spalte „Stand“ (verbucht, storniert). Das Lesen der Antworten von Anmeldungen wird jetzt wie Ernährung und Allergien protokolliert; Exporte mit Gesundheits- oder Bankdaten meldet nur, wer diese Daten lesen darf. (#14)

## 2026.12.21+10 – 21.12.2026 · Datenauskunft und Löschfristen

- Datenauskunft vollständig (#27): Sie enthält jetzt auch Dokumente (Angaben zur Datei), Unterschriften (als Bild), Markierungen auf Fotos, den Änderungsverlauf, Einsichtnahmen in Führungszeugnisse und die Daten des Logins in Authentik; die eigene Auskunft unter „Mein Konto“ wird protokolliert. Wird eine Person mit Login gelöscht, steht der Login unter Verwaltung → Zugänge als „Person gelöscht“, bis er in Authentik gelöscht und hier als erledigt markiert ist.

- Löschfristen für alle Daten (#10): Automatisches Löschen ist jetzt standardmäßig an. Neu gelöscht werden ehemalige Mitglieder ganz (Standard 36 Monate nach dem Austritt), Kontaktdaten der Anmeldenden und Namen von Gästen (12 Monate nach dem Termin), Unterschriften (36 Monate), Beitragseinträge und SEPA-Dateien (10 Jahre nach Jahresende) und Dokumente je Tag (Frist unter Organisation → Dokument-Tags). „Ehemalig“ geht nur noch mit Austrittsdatum. Beitragseinträge bleiben beim Löschen einer Person ohne Namen erhalten; Dateien und Profilbilder gelöschter Einträge räumt der Server in derselben Nacht weg.

## 2026.12.21+3 – 21.12.2026 · Öffentlich unter der EUPL

- Das Projekt ist öffentlich und steht unter der EUPL-1.2 (`LICENSE`); `SECURITY.md` beschreibt, wie Sicherheitslücken vertraulich gemeldet werden. Die früheren Issues und Pull Requests liegen im privaten Archiv `sms-archiv`.

## 2026.12.18+1 – 18.12.2026 · Sicherere Anmeldung

- Verwaltung → Zugänge → Freischaltungen zeigt nur noch Registrierungen, die über diese Installation kamen: Jede Installation hat einen eigenen Registrierungsablauf und eine eigene Warte-Gruppe in Authentik (z. B. „SMS Beta Wartend“); Wartende von Fermate oder einer anderen Installation erscheinen nicht mehr. (sms-archiv#234)

- Authentik sieht bei Abläufen in der App (Registrierung, Passwort, zweiter Faktor) jetzt die Adresse der Person statt der des Servers; seine eigenen Sperren und das Ereignisprotokoll greifen damit je Person. (sms-archiv#238)

- Die Installation hat einen eigenen Signaturschlüssel, prüft die Zielgruppe (`aud`) der Token und nutzt für jede Datenbankrolle ein eigenes Passwort. Mit `generate-env.py --renew jwt|roles` lassen sich Schlüssel und Passwörter erneuern. (sms-archiv#239)

- Beim Schlüsselwechsel für vertrauliche Daten werden jetzt auch Unterschriften und Dokumente der Mitglieder neu verschlüsselt (`sms-admin.py seal`); Verwaltung → Datenschutz zählt sie mit. (sms-archiv#240)

- Abmelden widerruft jetzt auch das Refresh-Token; zusätzlich sendet der Server eine Content Security Policy (zunächst nur als Bericht, ohne etwas zu blockieren). (sms-archiv#237)

- Anmeldung in der App gegen Passwortraten geschützt: Fehlversuche bei Passwort, Kennung und zweitem Faktor werden je Sitzung (5), je Login (8) und je Adresse (25) gezählt; danach wird der Ablauf beendet und für 15 Minuten gesperrt. (sms-archiv#238)

## 2026.12.15+2 – 15.12.2026 · Gesundheitsdaten nur nach Bedarf

- Gesundheitsdaten nur nach Bedarf (sms-archiv#248): Die Führungsrunde sieht Gesundheitsdaten nur noch der Gruppen, die sie leitet. Die Stammesführung kann für einen Termin (z. B. ein Lager) einzelnen Personen das Recht geben, die Gesundheitsdaten der Angemeldeten zu sehen (bis 7 Tage nach dem Ende). Der Kassenwart hat keinen Zugriff darauf. Auf der Beta wird dafür `health` aus der Rolle Führungsrunde entfernt.

- Öffentliche Anmeldung gegen Missbrauch geschützt: die Begrenzung zählt IPv6 je /64, zusätzlich je Termin und je Empfängeradresse und löscht nie alle Zähler; die Bestätigungsmail enthält keine eingegebenen Namen mehr, und eine doppelte Anmeldung verrät keine Namen. (sms-archiv#249)

- Datenschutzvorlagen an den tatsächlichen Stand angepasst: Zugriffskreis für Gesundheits- und Bankdaten, Protokollierung, Löschfristen und Karenzzeit, Dokumente, Fundsachen, Live-Feed, Server-Protokolle, Browser-Speicher, Adresssuche, Angaben über Dritte, Widerspruch, Drittländer; neu: Kurzfassung in einfacher Sprache. (sms-archiv#254)

- Ehemalige verlieren den Zugriff: Ein Login, dessen Person „Ehemalig“ ist, sieht nach der Karenzzeit (Standard 3 Monate nach dem Austritt, einstellbar unter Verwaltung → Datenschutz) keine Familien, Gruppen, Termine, Fotos und Dateien mehr; die Datenauskunft bleibt. In Verwaltung → Zugänge sind solche Logins markiert. (sms-archiv#247)

## 2026.12.9+3 – 09.12.2026 · Sicherheit und Datenschutz

### Geändert
- Datenschutz: Gesundheitsdaten und Notfallkontakte sieht nur noch, wer die Familie ist, die Gruppe leitet oder das Recht „Gesundheit“ hat. Die Rolle Führungsrunde braucht dieses Recht nicht mehr (die Beispielkonfiguration und die Rollenmatrix weisen darauf hin). Für Fahrten und Lager vergibt die Stammesführung beim Termin („Gesundheitsdaten einsehen“) einer Person die Einsicht in die Daten der Angemeldeten und der Gruppen dieses Termins, nur lesend und bis sieben Tage nach dem Ende. Der Kassenwart sieht weiterhin keine Gesundheitsdaten. Auf der Beta muss das Recht „Gesundheit“ bei der Führungsrunde in der Rollenkonfiguration entfernt werden. (sms-archiv#248)
- Technik: Alle Pakete sind aktualisiert, darunter Vuetify 4.4.0 (Oberfläche), Vue 3.5.47, Vite 8.4, Tiptap 3.35.2 und DOMPurify 3.5.1; ebenso die Pakete der sms-api. (sms-archiv#346)
- Sicherheit: Den Speicherort der Dateien (Verwaltung → Organisation → Speicher) ändern nur noch Plattform-Administratoren, denn er gilt für die ganze Installation. Als Ziel sind nur öffentliche https-Server erlaubt (keine internen Adressen oder Dienstnamen, keine Zugangsdaten in der Adresse, keine Zeilenumbrüche in den Eingaben); Fehlertexte des Zielservers stehen nur noch im Log. (sms-archiv#243)
- Sicherheit: Fotos und Anhänge von Terminen sind nur noch für die sichtbar, die den Termin bzw. die Galerie sehen dürfen (interne Kalender, Zielgruppen). Bisher konnte jedes Mitglied die Dateien aller Termine abrufen. (sms-archiv#246)
- Sicherheit: Sperren, Abmelden und das Zurücksetzen des zweiten Faktors sind der Administration (Recht „Organisation verwalten“) vorbehalten. Ein Login lässt sich nur noch mit einer Person verknüpfen oder verwalten, wenn er zu dieser Installation gehört (Zugangsgruppe oder wartende Registrierung); Administratoren und technische Konten sind ausgenommen, die Antwort nennt keinen Namen mehr. Rollen gehen nur an Logins dieser Installation. (sms-archiv#231)
- Sicherheit: Wer „Ansehen als“ nutzt, wird im Protokoll vermerkt (wer hat wann als welche Rolle geschaut). Der Rollentausch gibt nur Rollen frei, die nicht mehr Rechte haben als die eigene. (sms-archiv#230)
- Datenschutz: Führungszeugnisse werden nicht mehr als Datei abgelegt. Am Mitglied wird stattdessen nur die Einsichtnahme eingetragen (eingesehen am, Datum des Zeugnisses, einschlägige Verurteilung ja/nein, Wiedervorlage); der Datei-Tag „Führungszeugnis“ entfällt, ein vorhandener Tag ohne Dateien wird gelöscht. Die Einträge werden sechs Monate nach dem Ende der Tätigkeit zur Löschung vorgeschlagen (Verwaltung → Datenschutz). Auf der Beta bitte prüfen, ob Dateien mit diesem Tag liegen, und sie löschen. (sms-archiv#229)
- Sicherheit: Eine Einladung verknüpft die erste Anmeldung nur noch dann mit der Person, wenn der Login aus genau dieser Einladung entstanden ist. Wer lediglich dieselbe E-Mail-Adresse einträgt, übernimmt keinen Zugriff mehr. Die Verknüpfung steht im Protokoll. Offene Einladungen aus der Zeit davor müssen neu verschickt werden. (sms-archiv#228)
- Sicherheit: Hochgeladene Dateien werden nach Typ und Größe geprüft. Bilder-Ordner (Profilbilder, Galerie, Fundsachen) nehmen nur JPEG, PNG, WebP und GIF an, Anhänge von Terminen und Mails zusätzlich PDF, Text und Office-Dokumente; SVG und HTML werden abgelehnt. (sms-archiv#227)

## 2026.11.25+4 – 25.11.2026 · Finanzen im Kassenbuch

### Neu
- Kassenbuch: „Finanzen“ und „Kassenbuch“ sind ein Bereich. Beitragsjahre, Lastschriften und SEPA-Einstellungen sind Reiter im Kassenbuch (sichtbar mit dem Recht „Beiträge“); der Menüpunkt „Finanzen“ und das Kürzel `g y` entfallen, alte Links auf /finanzen führen ins Kassenbuch. (sms-archiv#332)

## 2026.11.25+1 – 25.11.2026 · Kassenbuch

### Neu
- Kassenbuch: Kassenbericht zum Vereinsjahr. Auf Knopfdruck als PDF (Gesamtübersicht, Kontostände je Konto, Entwicklung der Kontostände als Liniendiagramm, Aktionen und Fahrten mit Kosten je Teilnehmer, Überkategorien als Balken, Stufen und Gruppen mit Vorjahr, Soll-Ist zum Haushaltsplan, Vorjahresvergleich, Kassenstürze und offene Punkte, Buchungsliste mit Belegverzeichnis und Felder für die Kassenprüfung), als Excel mit einem Blatt je Abschnitt und die Buchungsliste als CSV. Das Archiv (ZIP) fasst Bericht, Buchungsliste, Belege und Kontoauszüge des Jahres für die Aufbewahrung von zehn Jahren zusammen. (sms-archiv#315)
- Kassenbuch: Belegexport pro Aktion oder Fahrt. In der Übersicht der Aktion erzeugt „Belege exportieren“ mit einem Klick ein Sammel-PDF (Deckblatt mit der Buchungsliste und den Summen, danach alle Belege nach Beleg-Nr. sortiert und beschriftet) oder ein ZIP mit den Belegdateien und der Buchungsliste als PDF und CSV. Buchungen ohne Beleg sind auf dem Deckblatt markiert. Jeder Export wird protokolliert. (sms-archiv#314)
- Kassenbuch: Kontoauszüge. Auszüge (PDF oder Bild) lassen sich je Konto und Zeitraum hochladen, ansehen und herunterladen; sie liegen verschlüsselt im privaten Speicher. Mit dem Endsaldo vom Auszug zeigt das Kassenbuch den Unterschied zum Buchsaldo am Periodenende. „Als geprüft markieren“ bestätigt, dass die Buchungen vollständig sind; geprüfte Auszüge werden zehn Jahre aufbewahrt. Nicht geprüfte stehen unter „Offene Punkte“. (sms-archiv#313)
- Kassenbuch: Beiträge und Teilnehmergebühren. Der Reiter „Beiträge & Gebühren“ listet, wer noch zahlen muss (Jahresbeiträge und Teilnehmergebühren der Anmeldungen), und bezahlt ist, was als Lastschrift eingezogen oder von einer Buchung gedeckt wurde: Eine Einnahme lässt sich einer oder mehreren Forderungen zuordnen (eine Sammelüberweisung zahlt mehrere). Eine Lastschrift-Datei wird, wenn das Geld da ist, als eine Einnahme verbucht. Offene Beträge stehen unter „Offene Punkte“. (sms-archiv#312)
- Kassenbuch: Auslagenerstattung. Leitungen und alle mit dem Recht „Auslagen einreichen“ reichen ausgelegtes Geld mit Beleg ein (auch als Foto vom Handy) und geben die Bankverbindung an (verschlüsselt). Die Kasse prüft und ordnet zu, die Stammesführung genehmigt, die Kasse erstattet: dabei entsteht die Buchung samt Beleg. Niemand bearbeitet die eigene Auslage. Bei jedem Schritt gibt es eine Benachrichtigung; die eigenen Auslagen stehen unter „Auslagen“, die Kasse sieht alle im Reiter „Erstattungen“. (sms-archiv#311)
- Kassenbuch: Vorlagen für wiederkehrende Buchungen (z. B. Versicherung, Miete) mit Turnus monatlich, vierteljährlich oder jährlich. Eine Vorlage bucht nichts selbst: Ist sie fällig, erzeugt „Fällige Entwürfe erzeugen“ einen Entwurf, den die Kassenwartin oder der Kassenwart prüft und bucht. Fällige Vorlagen stehen unter „Offene Punkte“. (sms-archiv#310)
- Kassenbuch: Haushaltsplan. Je Jahr lassen sich Soll-Werte pro Überkategorie (und optional pro Stufe/Gruppe) für Einnahmen und Ausgaben eintragen; daneben steht laufend das Ist aus den Buchungen mit Differenz, Fortschrittsbalken und dem Vorjahr als Orientierung. Der Plan des Vorjahres lässt sich übernehmen; in einem abgeschlossenen Jahr ist er gesperrt. (sms-archiv#309)
- Kassenbuch: Aktionen und Fahrten zeigen Einnahmen, Ausgaben, Saldo und wie viel vom Budget übrig ist; ein Klick öffnet die Übersicht nach Überkategorien und die Fahrtenabrechnung: Teilnehmerzahl (auf Wunsch aus den Anmeldungen), Kosten je Teilnehmer, Kilometergeld und der empfohlene Teilnehmerbeitrag. „Buchungen anzeigen“ springt zu den Buchungen der Aktion. (sms-archiv#308)
- Kassenbuch: Die Übersicht „Offene Punkte“ zeigt, was noch zu tun ist: Buchungen, die auf Freigabe warten, gebuchte Buchungen ohne Beleg und Entwürfe, jeweils mit Zahl und einem Link auf die passende Liste. Die Zahl steht auch am Reiter. Weitere Punkte (Kontoauszüge, Erstattungen, Beiträge) kommen mit ihren Funktionen dazu. (sms-archiv#307)
- Kassenbuch: Filter und Export der Buchungen (Zeitraum, Konto, Kategorie, Aktion/Fahrt, Stufe/Gruppe, Betrag, Text, mit/ohne Beleg; als CSV oder Excel), Kontostand je Konto mit Verlauf am Monatsende (Diagramm) und das Kassensturz-Protokoll für Barkassen: Scheine und Münzen zählen, Soll laut Kassenbuch gegen Ist, Differenz, Unterschrift, als PDF; ein Protokoll lässt sich nicht mehr ändern. (sms-archiv#306)
- Kassenbuch: Vier-Augen-Prinzip und Jahresabschluss. Ab der Freigabegrenze (Verwaltung → Organisation) legt „Buchen“ die Buchung nur vor; eine zweite Person aus der Stammesführung gibt sie frei (dann bekommt sie ihre Beleg-Nr.) oder weist sie mit Grund zurück, die einreichende Person kann sie zurückziehen. Die Stammesführung wird per Push informiert. Ein Vereinsjahr lässt sich abschließen (danach gesperrt, Korrekturen nur per Storno im offenen Jahr) und von der Stammesführung mit Begründung wieder öffnen. (sms-archiv#305)
- Kassenbuch: Belege (PDF, JPEG, PNG, WebP) an Buchungen anhängen, mehrere pro Buchung, auch als Foto direkt vom Handy. Die Dateien liegen verschlüsselt im privaten Speicher, jeder Abruf wird protokolliert. Belege gebuchter Buchungen werden zehn Jahre aufbewahrt und nicht gelöscht; fehlende Belege sind in der Liste markiert. (sms-archiv#304)
- Kassenbuch: Buchungen mit Datum, Betrag, Einnahme/Ausgabe, Konto und Text. Ein Betrag lässt sich auf mehrere Kategorien, Aktionen/Fahrten und Stufen/Gruppen aufteilen; die Teilbeträge müssen zusammen den Gesamtbetrag ergeben. Die Beleg-Nr. (Jahr und laufende Nummer) wird beim Buchen vergeben. Gebuchtes ist festgeschrieben und wird nur storniert (Gegenbuchung, das Original bleibt sichtbar). Umbuchungen zwischen Konten, Entwürfe und eine Warnung bei möglichen Dubletten. (sms-archiv#303)
- Kassenbuch (Anfang): Neuer Bereich „Kassenbuch“ mit Konten und Kassen (Bank oder bar, Anfangsbestand zum Stichtag), Kategorien und Aktionen/Fahrten (Zeitraum, Budget, offen/abgeschlossen). Neue Rolle „Kassenprüfung“ (nur lesen); Rechte „Kassenbuch“ (lesen, bearbeiten, freigeben). Unter Verwaltung → Organisation lässt sich die Freigabegrenze für das Vier-Augen-Prinzip eintragen (wirkt mit den Buchungen, die folgen). (sms-archiv#302)

## 2026.11.24+5 – 24.11.2026 · Server aktualisiert

### Geändert
- Technik: Das Update-Skript der Installationen aktualisiert alle Dienste (nicht nur die API) und wartet beim Gesundheitstest, bis der Server antwortet. (sms-archiv#300)
- Technik: Alle bekannten Sicherheitswarnungen der verwendeten Bibliotheken sind behoben; der alte Firebase-Ordner ist entfernt. (sms-archiv#297)
- Technik: Server und Datenbank sind aktualisiert (Datenbank 17.12, PostgREST 16, Realtime 2.174, Storage 1.98, rclone 1.76, Node 24, Fastify, postgres 4, web-push 4, GitHub-Aktionen checkout 7). (sms-archiv#295)

## 2026.11.24+1 – 24.11.2026 · App aktualisiert

### Geändert
- Technik: Die Bibliotheken der App sind aktualisiert (u. a. Vuetify 4.3, Vue Router 5, Pinia 4, Vite 8, Editor Tiptap 3.35, DOMPurify 3.4.18). Große Excel-Listen werden im Hintergrund gepackt, damit die Seite dabei nicht hängt. (sms-archiv#293)

## 2026.11.23+5 – 23.11.2026 · Fahrtenmappe und offline

### Neu
- Fahrtenmappe: Anwesenheit und Vorfälle (z. B. Verletzung, Medikament gegeben) lassen sich auch ohne Internet eintragen. Sie warten verschlüsselt auf dem Gerät und werden gesendet, sobald es eine Verbindung gibt und die Fahrtenmappe entsperrt ist; ein Hinweis zeigt, was noch wartet. Vorfälle sehen nur die Leitungen der Gruppen des Termins, auch online auf der Seite des Termins. (sms-archiv#285)
- Fahrtenmappe: Wer eine Gruppe eines Termins leitet, speichert auf der Seite des Termins die Daten der Teilnehmenden für unterwegs: Notfallkontakte, Erziehungsberechtigte mit Telefonnummer, Gesundheitsdaten, Angaben der Anmeldung und Fotoerlaubnis. Sie liegen verschlüsselt auf dem Gerät und öffnen sich nur mit einem Passkey (Fingerabdruck, Gesicht), auch ohne Internet. Möglich vom Tag vor bis zum Tag nach dem Termin; danach löscht die App sie. In Mein Konto lässt sich eine Fahrtenmappe sperren, z. B. wenn ein Handy verloren geht. (sms-archiv#284)
- Offline: Das SMS startet auch ohne Internet und sagt, dass keine Verbindung besteht; sobald der Server wieder antwortet, geht es dort weiter, wo man war. Bricht die Verbindung ab, während die App offen ist, erscheint ein Hinweis. Ohne Verbindung bleibt man angemeldet. (sms-archiv#283)

## 2026.11.15+6 – 15.11.2026 · Website-API

### Neu
- Website-API: Die neue Website holt beim Bauen Gruppen, Organigramm und Termine aus dem SMS, mit einem API-Token aus Verwaltung → Organisation → Website. Sie bekommt nur Namen, und nur von Personen, die zugestimmt haben. Was eine Gruppe dort zeigt (Gruppenstunde, Alter, Beschreibung …), steht beim Bearbeiten der Gruppe unter „Website“; welche Termine, beim Kalender. (sms-archiv#275)
- Mein Konto → Auf der Website: Wer auf der Website genannt würde (Amt, Leitung, Mitglied), stimmt dort zu, für sich und die eigenen Kinder, und wählt die Form des Namens (Vorname, Vor- und Nachname, Fahrtenname …). Ohne Zustimmung erscheint kein Name. (sms-archiv#276)

## 2026.11.15+3 – 15.11.2026 · Benachrichtigungszentrale

### Neu
- Benachrichtigungszentrale: Die Glocke oben rechts zeigt ungelesene Benachrichtigungen und die letzten drei; „Alle ansehen“ führt zur Übersicht unter /notifications. Alles, was bisher nur als Push kam (Feedback-Antworten, Ankündigungen, Freigaben, Live-Feed, Benachrichtigungen der Verwaltung, Registrierungen), landet dort, auch ohne Push. Ein Klick auf einen Push markiert ihn als gelesen. (sms-archiv#273)

## 2026.11.15+1 – 15.11.2026 · Antworten auf Feedback

### Neu
- Tickets beantworten: Die Entwicklung kann zu einem Ticket eine Antwort schreiben, es auf erledigt oder abgelehnt setzen und die Melderin oder den Melder per Push benachrichtigen („Speichern und benachrichtigen“). Die Antwort steht in Mein Konto unter „Mein Feedback“ (sms-archiv#271).

## 2026.11.14+4 – 14.11.2026 · Passwort anzeigen

### Neu
- Passwort anzeigen: Beim Anmelden (Authentik-Seite und in der App beim Bestätigen mit dem Passwort) gibt es am Passwortfeld einen Auge-Knopf. Er nutzt Authentiks eigene Einstellung „Passwort anzeigen“ der Passwort-Stufe.

## 2026.11.14+2 – 14.11.2026 · Feedback und Sicherheit

### Neu
- Feedback: Ein kleiner Button unten rechts auf jeder Seite öffnet ein Formular für Wünsche, Fehler und Änderungen. Das Ticket enthält Name, Link der Seite, App-Version und Browser. Die neue Rolle „Entwickler“ liest und bearbeitet die Tickets unter Verwaltung → Tickets (Tabelle mit Suche, Status und Notiz) (sms-archiv#268).

### Behoben
- Sicherheit: Das Server-Image (sms-api) wird auf einem festen, aktuellen Basis-Image gebaut, spielt beim Bauen alle Systempaket-Updates ein und enthält keinen Paketmanager (npm) mehr (Teil von sms-archiv#236).
- Geteilte Geräte: Beim Abmelden werden die letzten Suchtreffer (Namen) und gespeicherte Textentwürfe (Fahrtenbericht, Feed-Beitrag) aus dem Browser gelöscht. Eine Push-Benachrichtigung öffnet nur noch Seiten dieser App (Teil von sms-archiv#242).
- Sicherheit: Die Bibliotheken für PDF-Listen (jsPDF 4.2.1, jspdf-autotable 5.0.9) und für das Bereinigen von Text (DOMPurify 3.4.17) sind auf aktuelle Versionen gehoben; damit entfallen zwei kritische und sieben hohe bekannte Schwachstellen (Teil von sms-archiv#236).
- Rollen: Wer die Organisation einrichten darf, kann Rollen nur noch innerhalb der eigenen Rechte ändern. Die Stammesführung kann sich oder anderen keine Rechte geben, die sie selbst nicht hat (z. B. „Alle Rechte“ oder Bankdaten), und die Administrator- und Kassenrolle nicht ändern. Schlüssel und Authentik-Gruppe einer Rolle sind in der App nicht mehr änderbar. Im Rollen-Dialog sind nicht vergebbare Rechte ausgegraut (sms-archiv#251).
- Gruppen: Eine Gruppenleitung kann nur noch Personen in ihre Gruppe aufnehmen, die sie bereits sehen darf. Vorher ließ sich damit jedes Mitglied eintragen und danach dessen Gesundheitsbogen lesen. Wer Gruppen verwalten darf, ordnet weiter alle zu (sms-archiv#253).
- „Ansehen als“: Die Stammesführung kann nur noch Rollen ansehen, die nicht mehr Rechte haben als sie selbst (vorher auch „Administrator“ mit Bank- und Beitragsdaten). Echte Administratoren sehen weiter jede Rolle (sms-archiv#230).
- Fotos: Die Datei eines hochgeladenen Fotos lässt sich nicht mehr austauschen (Pfad und Vorschaubild sind nach dem Hochladen fest), Fotos in eine andere Galerie verschieben dürfen nur Galerie-Verantwortliche, und Dateien im Fotospeicher ersetzt oder löscht nur, wer sie hochgeladen hat, oder wer Galerien verwalten darf (sms-archiv#255).
- Rundmails: Nach der Freigabe lassen sich Text, Anhänge und Empfänger nicht mehr heimlich ändern. Ändert jemand eine freigegebene oder fehlgeschlagene Mail, geht sie zurück auf „Ausstehend“ und braucht eine neue Freigabe; versendete Mails sind gesperrt (nur Archivieren geht), und die versendete Fassung lässt sich nicht überschreiben (sms-archiv#252).
- Mail-Anhänge und Push-Adressen werden geprüft: Anhänge müssen im Ordner der eigenen Organisation liegen (kein „..“), Push-Adressen müssen https-Adressen eines Servernamens sein (sms-archiv#250).
- CSV-Export: Texte, die mit „=“, „+“, „-“ oder „@“ beginnen, bekommen ein Hochkomma davor, damit Excel sie nicht als Formel ausführt (sms-archiv#241).

## 2026.11.11+3 – 11.11.2026 · Gruppenauswahl, Push für Ankündigungen

### Geändert
- Gruppenauswahl: überall, wo Gruppen per Auswahlfeld gewählt werden (Ankündigungen, Termine, Kalender, Links, neue Person, „Gehört zu“ bei Gruppen, Gruppenfilter im Kalender), stehen die Gruppen wie bei den Mails eingerückt wie im Gruppenbaum und mit Farbpunkt bzw. farbigen Chips (sms-archiv#223).

### Neu
- Ankündigungen: beim Erstellen lässt sich per Schalter eine Push-Benachrichtigung senden (kein E-Mail), automatisch nur an die gewählten Gruppen mit ihren Untergruppen, Familien und Leitungen (ohne Gruppen an alle). Jede Ankündigung wird höchstens einmal gepusht, und nur wenn sie schon sichtbar ist (sms-archiv#224).

## 2026.11.10+9 – 10.11.2026 · Startseite und Mails aufgeräumt

### Geändert
- Startseite: Neue Ankündigungen und die Verwaltung von Ankündigungen und Links laufen über einen Fab-Button unten rechts (am Computer ein Menü, auf dem Handy ein BottomSheet) und nur für Logins mit dem Recht. Der Knopf „Ankündigung“ in der Übersicht und der Stift an der Karte „Links“ entfallen. „Ankündigungen verwalten“ und „Links verwalten“ sind eigene Seiten (Verwaltung → Ankündigungen / Links) mit Tabelle, Suche und Filtern statt Dialogen (sms-archiv#215, sms-archiv#216).
- Startseite: die Karte „Links“ erscheint nur noch, wenn es Links gibt (sms-archiv#216).
- Mails: die Reiter „In Arbeit“, „Versendet“ und „Archiv“ stehen wie bei Mitglieder unter dem Titel (eigene Adressen /mails, /mails/versendet, /mails/archiv). Am Computer ist die Liste eine Tabelle mit Suche und Sortierung (Betreff, Gruppen, Absender, Datum, Status); auf dem Handy bleibt die Liste (sms-archiv#217).
- Kalender-Tabelle: die Terminnamen sind keine blauen, unterstrichenen Links mehr, sondern Text in der Textfarbe (Primärfarbe nur beim Darüberfahren); die Spalte ist breiter, die ganze Zeile klickbar (sms-archiv#214).
- Breadcrumbs: ein Haus-Symbol statt „Start“ und „>“ als Trenner statt „/“ (sms-archiv#218).

## 2026.11.10+4 – 10.11.2026 · Suche im Kalender

### Neu
- Kalender: neues Suchfeld (Titel, Ort, Beschreibung, Gruppen), das in allen Ansichten gilt. Die Listenansicht ist am Computer jetzt eine Tabelle (sortierbar nach Datum, Titel, Ort) mit Filtern nach Gruppe und Anmeldung; auf dem Handy bleibt die bisherige Liste (sms-archiv#209).

### Behoben
- Startseite: Die Karten erscheinen gemeinsam, sobald alles geladen ist, statt nacheinander. Das Masonry springt nicht mehr, wenn z. B. „Offene Anmeldungen“ nachlädt (sms-archiv#210).

### Geändert
- „Mein Verlauf“ steht jetzt unter „Mein Konto“ im Reiter „Verlauf“ (der Menüpunkt entfällt, der alte Link leitet weiter). Verwaltet ein Login mehrere Personen, steht dort „Verlauf der Familie“ mit einer Auswahl pro Person; im Modus „Für mich“ nur die eigene Person (sms-archiv#207).

## 2026.11.9+10 – 09.11.2026 · Organigramm und Rollentausch

### Neu
- Verwaltung → Organisation → Allgemein: neuer Schalter „Unterschrift bei der Anmeldung verlangen“. Aus: der Unterschrift-Dialog erscheint bei der Anmeldung zu Terminen nicht mehr, es wird keine Unterschrift gespeichert. Standard bleibt an (sms-archiv#205).
- Rollentausch für Administratoren: im Menü unten links („Ansicht als“) lässt sich das SMS vorübergehend als Mitglied/Familie, Führungsrunde, Stammesführung oder Kassenwart ansehen; dann gelten wirklich nur die Rechte und Daten dieser Rolle. Ein Hinweis oben mit „Zurück zur eigenen Rolle“ beendet es (sms-archiv#191).
- Neues Organigramm unter Mitglieder (Tab „Organigramm“): die Gruppen als Baum mit ihren Leitungen (automatisch) und eigenen Ämtern wie Stammesführung oder Kassenwart, die man mit „+ Amt“ von Hand einträgt. Wer die Mitgliederseiten nicht sieht, findet es als eigene Seite „Organigramm“ (nur lesen) (sms-archiv#195).
- Die Seiten unter Mitglieder haben jetzt gerade Adressen: /mitglieder, /mitglieder/gruppen, /mitglieder/organigramm, /mitglieder/haushalte, /mitglieder/listen (sms-archiv#195).
- Gruppen: jede Gruppe kann ein Profilbild (klein, quadratisch: Gruppenbaum, Chips) und ein Gruppenbild (breit, oben auf der Seite der Gruppe) haben; beides lädt man beim Bearbeiten der Gruppe (Stift) hoch (sms-archiv#193).
- Mails: die gewählten Gruppen stehen im Auswahlfeld in der Gruppenfarbe; die Liste ist wie der Gruppenbaum eingerückt und zeigt die Farbe als Punkt (sms-archiv#194).
- Am Computer stehen über dem Seitentitel Breadcrumbs (z. B. „Start › Kalender › Termin“); jeder Eintrag außer dem letzten führt zur Seite darüber (sms-archiv#192).
- Startseite: Termine, für die du oder jemand aus deiner Familie schon angemeldet ist, stehen nicht mehr unter „Offene Anmeldungen“ (sms-archiv#190).

## 2026.11.1+4 – 01.11.2026 · Untergruppen bei Terminen

### Neu
- Termine: Ist eine Gruppe gewählt, sind ihre Untergruppen schon enthalten und werden nicht mehr zusätzlich angegeben; im Dialog stehen sie als „in … enthalten“. Bestehende Termine sind aufgeräumt (sms-archiv#182).
- Galerie eines Termins: der Ort ist nicht mehr unterstrichen (sms-archiv#181).
- Titelbild eines Termins: auf dem Handy bleibt unter dem Bild kein leerer grauer Streifen mehr (Galerie und Termin) (sms-archiv#180).

## 2026.10.30+1 – 30.10.2026 · Fundsachen und Zahlungen

### Neu
- Fundsachen: „Das gehört mir“ meldet Besitzer*innen; Namen sehen nur die meldende Person, Stammesführung, Führungsrunde und Administration, alle anderen den Hinweis „Besitzer*in gemeldet“. „Abgeholt“ steht jetzt im Drei-Punkte-Menü. Das Symbol ist größer; mit Foto zeigt es das Foto (gleiche Größe), ein Klick öffnet es groß wie in der Galerie, bei mehreren Bildern zum Blättern (sms-archiv#164).
- Die Warteliste und die Höchstzahl bei Anmeldungen gibt es nicht mehr: wer sich anmeldet, ist angemeldet. Bisherige Wartelisten-Einträge sind jetzt normale Anmeldungen (sms-archiv#163).
- Einstellungen → Über diese Installation: neuer Knopf „GitHub“ öffnet das Repository in einem neuen Tab (sms-archiv#166).
- Einstellungen: die Karten stehen wie auf der Startseite im Masonry-Layout (sms-archiv#165).
- Eingabefelder sind immer gleich hoch, auch wenn das Nachbarfeld einen Hinweistext hat (sms-archiv#162).
- Die Karte „Meine Daten“ ist von der Startseite entfernt (sms-archiv#161).
- Datumsfelder heißen überall TT.MM.JJJJ (Zahlungen, Fotodetails), nicht mehr nach der Einstellung des Browsers mit „/“ (sms-archiv#159).
- Zahlungen bei Terminen: statt eines Hakens eine Tabelle („Zahlungen“ am Termin) mit bezahlt/offen, Art (Lastschrift, Überweisung, bar), Datum und Notiz, Summen und mehrere Personen auf einmal. Ein Lastschrifteinzug trägt Art und Einzugsdatum selbst ein (sms-archiv#157).

## 2026.10.27+2 – 27.10.2026 · Kleine Korrekturen

### Neu
- Die Checkliste „Los geht’s“ ist von der Startseite wieder entfernt; die geführte Tour bleibt (sms-archiv#155).
- App-Symbol: auf dem Startbildschirm hat das Fuchs-Logo jetzt rundherum Rand und wird nicht mehr am runden Rand abgeschnitten (sms-archiv#154).

## 2026.10.26+27 – 26.10.2026 · Unterschriften, Dateien, Kalenderansichten

### Neu
- Anmeldung mit Unterschrift: Nach „Anmelden“ erscheint ein Dialog mit einem weißen Feld zum Unterschreiben (Finger, Stift, Maus); ohne Unterschrift wird die Anmeldung nicht abgeschickt. Die Unterschrift wird verschlüsselt gespeichert und ist nur für Administration und Stammesführung sichtbar (neues Recht „Unterschriften“): bei den Anmeldungen eines Termins über „Unterschrift“, jeder Abruf steht im Protokoll (sms-archiv#143).
- Dateien am Mitglied: Karte „Dateien“ zum Hochladen, Ansehen, Herunterladen und Löschen (PDF und Bilder bis 10 MB), jede Datei mit einem Tag. Die Tags richtest du unter Verwaltung → Organisation → Dokument-Tags ein (Vorgabe: Foto-Einverständniserklärung, Führungszeugnis). Neues Recht „Dokumente“ (Administration und Stammesführung); die Dateien liegen verschlüsselt, jeder Abruf steht im Protokoll (sms-archiv#141).
- Fotoerlaubnis nach Verwendung: Website, Social Media und Print einzeln (am Mitglied, in „Fotos von …“ und in den Listen). Beim Markieren von Gesichtern zeigt jede Person, wofür sie erlaubt hat, und jedes Foto, ob es für Website, Social Media und Print verwendet werden darf. Die Website (öffentliche Galerien) folgt weiter dem bisherigen „Fotoerlaubnis“; bestehende „Ja“ gelten für alle drei (sms-archiv#142).
- Kalender: die Ansicht wählst du wie bei Google Kalender: Liste, Tag, 3 Tage, Woche oder Monat (Tasten L, T, 3, W, M), mit „Heute“, Vor/Zurück (Pfeiltasten) und Titel mit Kalenderwoche. Die Wahl wird gemerkt (sms-archiv#134).
- Startseite: neue Karte „Meine Anmeldungen“ mit den kommenden Terminen, zu denen du (oder dein Haushalt) angemeldet bist, samt Warteliste; im Kalender trägt so ein Termin den Hinweis „angemeldet“ (Liste) bzw. ein Häkchen (Monat) (sms-archiv#138).
- Mein Konto → „Ich verwalte“: umschalten zwischen „Für mich“ und „Als Haushalt“. Die Wahl bestimmt, für wen die Startseite und die Anmeldung gelten; als „Für mich“ meldest du dich mit „Mich anmelden“ an statt mit einem Namen aus der Familie (sms-archiv#133).
- Suche (Strg K): von einem Mitglied zu einem anderen springen öffnet jetzt auch das andere Mitglied (vorher blieb die alte Seite stehen); gilt ebenso für Termine, Haushalte und Galerien (sms-archiv#145).
- Mitglied: das Drei-Punkte-Menü steht ganz rechts hinter den Gruppen-Marken. Einführung: auf Tablets und schmalen Fenstern öffnet sich die Navigation für die Schritte, die auf sie zeigen (sms-archiv#121).
- Symbol-Knöpfe zeigen ihren Namen jetzt überall in einem eigenen Tooltip (auch per Tastatur) statt im weißen Kasten des Browsers; ein Test stellt sicher, dass kein Symbol-Knopf ohne Namen bleibt (sms-archiv#131).
- „Route“ öffnet ein Bottom-Sheet zur Wahl der Karten-App: Apple Karten, Google Maps, Waze oder OpenStreetMap, mit dem Ziel schon eingetragen (sms-archiv#132).
- „Dabei gewesen“ am Mitglied: die Balken stehen in Boxen wie bei den Haushalten (weiß, dünner Rand, mehr Innenabstand) statt auf grauem Grund (sms-archiv#137).
- Fundsachen und die Karten auf der Startseite stehen im Masonry-Layout wie bei den Mitgliedern: Spalten ohne Lücken, jede Karte nur so hoch wie nötig. Auf der Startseite ist der Abstand zwischen den Kachelreihen und zu den Karten darunter überall gleich (sms-archiv#129, sms-archiv#130).
- Termine über mehrere Tage nennen den Monat nur einmal: „Fr, 13. – So, 15. November“; nur bei verschiedenen Monaten steht er zweimal (sms-archiv#135).
- Einführung für neue Nutzer: eine kurze geführte Tour (Schritte je nach Rolle: Eltern, Leitung, Kasse, Verwaltung), beim ersten Anmelden angeboten. Der Stand wird je Login gespeichert; unter Einstellungen → Einführung wiederholen (sms-archiv#121).
- Das Suchfeld oben ist am Computer etwa 1,6-mal so breit (sms-archiv#126).

## 2026.10.26+12 – 26.10.2026 · Speicher wählen, Auszeichnungen

### Neu
- Verwaltung → Organisation → Speicher: wo die Dateien liegen, wählst du in der App: dieser Server, S3, Nextcloud (WebDAV) oder Google Drive. Zugangsdaten werden verschlüsselt gespeichert, mit Verbindungstest; der Wechsel ist ein geführter Umzug mit Fortschritt, Prüfung und Umschalten, der alte Speicher bleibt unangetastet (sms-archiv#110).
- Verwaltung → Dateien ist eine Seite: oben der Speicherverbrauch, darunter die Baumansicht mit der Größe je Ordner; Vorschaubilder werden getrennt gezählt und als Markierung je Datei gezeigt (sms-archiv#123).
- Der Text-Editor im Dialog „Neue Ankündigung“ ist am Computer wieder so breit wie der Dialog (sms-archiv#120).
- Aus „Halstücher“ werden „Auszeichnungen“: mehrere Kategorien mit Stufen, als Halstuch oder als Nadel (z. B. Bronze, Silber, Gold nach 5, 10, 20 Jahren im Musikverein). Einrichtung unter Verwaltung → Organisation → Auszeichnungen; bei den Pfadfindern sieht alles aus wie vorher. Was in der App angelegt wird, bleibt beim Einspielen der Konfiguration erhalten (sms-archiv#107).
- Finanzen → Lastschriften → „Neue Lastschrift“: der Kassenwart zieht einen frei gewählten Betrag von beliebigen Mitgliedern ein, ohne Beitragsjahr oder Termin; wie die anderen Läufe herunterladbar und zurücknehmbar (sms-archiv#104).
- „Dabei gewesen“ am Mitglied als Balken je Terminart; ein Klick öffnet alle Arten mit den einzelnen Terminen (sms-archiv#108).
- Mitglied: „Änderungen“ und „Datenauskunft“ liegen in einem Menü mit drei Punkten; die Leitung einer Gruppe änderst du nur noch auf der Seite der Gruppe (sms-archiv#105).
- App-Symbol auf Android wird beim Installieren nicht mehr abgeschnitten: eigenes Symbol mit Sicherheitsrand für runde und abgerundete Formen (sms-archiv#103).
- Termin: „Titelbild hinzufügen“ ist nur noch eine schmale Zeile; ein vorhandenes Titelbild läuft beim Scrollen mit leichtem Parallax-Effekt (nicht bei „Bewegung reduzieren“) (sms-archiv#109).
- Notfallkontakte erscheinen als kleine Karten in der Karte, wie die Haushalte (sms-archiv#106).
- Das Suchfeld sitzt am Computer in der Mitte der Leiste (sms-archiv#111).

## 2026.10.24+9 – 24.10.2026 · Mein Konto in der App

### Neu
- Mein Konto: Name, E-Mail-Adresse, Passwort und zweiter Faktor (Authenticator-App, Wiederherstellungscodes) ändern direkt in der App, nach Bestätigung mit dem Passwort; Konto erstellen, „Passwort vergessen?“ und Einladungen ebenfalls in der App statt bei Authentik. Sicherheitsschlüssel richtest du weiter bei Authentik ein (sms-archiv#97).

## 2026.10.24+5 – 24.10.2026 · Haushalte, Ankündigungen, Änderungen

### Neu
- Reiter „Haushalte“ unter Mitglieder: Haushalte suchen, anlegen, Personen zuordnen; im Mitglied ein Knopf „Zum Haushalt“ (sms-archiv#78).
- Anmeldung zu einem Termin von Hand schließen und wieder öffnen, unabhängig von der Frist (sms-archiv#76).
- Lastschrifteinzug für Termine mit Teilnahmebeitrag: Kassenwart zieht die Beiträge nach Anmeldeschluss per SEPA ein, auch rückgängig (sms-archiv#77).
- Verwaltung → Benachrichtigungen: Hooks schicken bei Fundsachen-Ereignissen (angelegt, geändert, abgeholt, archiviert, gelöscht) eine Mail oder Push an Ersteller, Auslöser oder Rollen; in Mein Konto abschaltbar (sms-archiv#73).
- Ankündigungen auf der Startseite: Titel, Text und eigene Link-Knöpfe, für gewählte Gruppen (inkl. Untergruppen, Familien, Leitungen), mit Sichtbar-ab/-bis; im Termin-Dialog „Auch als Ankündigung veröffentlichen“. Neues Recht „Ankündigungen“ (sms-archiv#74).
- Seite „Änderungen“ mit diesem Changelog, erreichbar unter Einstellungen → Über diese Installation (sms-archiv#75).

## 2026.10.23+4 – 23.10.2026 · Suche, Listen, Mein Konto

### Neu
- Suche und Navigation in der Mitte des Bildschirms: Strg/⌘+K, „/“ und „g“ plus Buchstabe (sms-archiv#36).
- Listen: gespeicherte Spaltenansichten der Mitgliedertabelle (sms-archiv#16).
- Mein Konto zeigt, wen du verwaltest, und verknüpft deinen Login mit einem Mitglied oder Haushalt (sms-archiv#17).
- Termin-Anmeldung füllt eingeladene Familienmitglieder vor (sms-archiv#19).
- Links auf der Startseite, sichtbar für gewählte Gruppen (sms-archiv#26).
- Push-Nachricht an die Verwaltung bei neuen Registrierungen; Logins ohne Mitglied sind hervorgehoben (sms-archiv#22).
- Kennzeichen „Beta“ bzw. „Dev“ neben dem Titel (sms-archiv#18).
- Versionsnummern im Format Jahr.Monat.Tag+Nummer des Tages (sms-archiv#40).

### Geändert
- Einheitliche maximale Seitenbreite am Desktop und besser lesbare Tabellen am Handy (sms-archiv#14, sms-archiv#21).
- „Dateien“ und „Medien“ sind eine Verwaltungsseite (sms-archiv#15).
- Eltern sehen im Kalender nur Termine der Gruppen ihrer Kinder (sms-archiv#27).
- Die Mitglieder-Suche findet auch Vornamen und Fahrtennamen (sms-archiv#30).
- Versendete Mails zeigen nur noch eine Vorschau; Mailvorlagen nur für die Verwaltung (sms-archiv#42, sms-archiv#46).
- „Konto“ und „Deine Rollen“ gehören zu Mein Konto; die Reiter unter Verwaltung → Organisation haben eine neue Reihenfolge (sms-archiv#41, sms-archiv#37).
- Titelbild eines Termins: Knopf und Dialog verbessert (sms-archiv#47).
- Gruppenleitungen sind wieder markiert (sms-archiv#48).
- Menü oben rechts auf der Anmeldeseite, wenn du angemeldet bist (sms-archiv#20).

### Behoben
- Ein Login ohne Mitglied sieht einen verständlichen Hinweis statt einer leeren Navigation (sms-archiv#28).
- Finanzen → Einstellungen sieht wieder richtig aus (sms-archiv#38).
- Konto-Einstellungen: kein Fehler „Ungültige nächste URL“ mehr (sms-archiv#29).

## 21.10.2026 · Beta, Finanzen und Datenschutz

### Neu
- Die Beta startet: eine zweite Installation mit eingeladenen Nutzenden und echten Mails, getrennt von der Entwicklung.
- Finanzen für den Kassenwart: Beitragsjahre mit den Monaten je Mitglied und SEPA-Lastschriften als Datei für die Bank.
- Eigener Mailserver je Organisation; versendete Mails lassen sich so ansehen, wie sie verschickt wurden.
- Mitgliederlisten mit Vorlagen und Export als PDF, Excel oder CSV; Mitglieder, Gruppen und Listen teilen sich einen Menüpunkt.
- Verwaltung → Protokoll: wer wann was getan hat (nur für die Administration, ein Jahr lang aufbewahrt).
- Farbpalette der Organisation für helles und dunkles Design; Zugänge als Tabelle; die Felder lassen sich übersichtlicher einrichten.
- Datenschutz: Gesundheits- und Bankdaten, Angaben aus Anmeldungen und SEPA-Dateien werden verschlüsselt gespeichert, jedes Lesen wird protokolliert. Neu sind die Datenauskunft (am Mitglied und in Mein Konto), Verwaltung → Datenschutz mit Löschfristen, die Einwilligung in Gesundheitsdaten bei öffentlichen Anmeldungen und Links zu Datenschutzerklärung und Impressum. Kartenausschnitte laden über den eigenen Server.

### Geändert
- Halstücher werden nur noch bei Terminen verliehen, bei denen das eingeschaltet ist.
- Anwesenheit sehen nur noch Gruppenleitungen und wer das Recht dazu hat.
- Wer eine Registrierung freigibt, eine Rolle vergibt oder einen Login mit einer Person verknüpft, gibt damit auch Zugang zur App.

### Behoben
- Eine Registrierung, die sich noch nie angemeldet hatte, ließ sich nicht freigeben.
- Eine Einladung scheitert nicht mehr, wenn der Mailserver nicht erreichbar ist: Der Link wird zum Weitergeben angezeigt.
- Die Dateiübersicht unter Verwaltung → Dateien zeigt wieder die richtigen Zahlen.

## 20.10.2026 · Anmeldungen, Fotos, Chronik und Live-Feed

### Neu
- Haushalte in der App: Personen einem neuen oder bestehenden Haushalt zuordnen, Rollen im Haushalt ändern, ausziehen.
- Verwaltung → Organisation: Name, App-Titel, Farben, Logo, Absendeadressen, Rollen, Gruppenarten, eigene Felder und Kalender; Änderungen gelten sofort.
- Das SMS lässt sich als App installieren und schickt Push-Benachrichtigungen (je Gerät in den Einstellungen einzuschalten), zuerst für Rundmails, die auf Freigabe warten.
- Mitgliederliste als CSV exportieren (die gefilterte Liste, passend für Excel).
- Anmeldung zu Terminen: je Kalender erlaubt und je Termin eingeschaltet, mit Frist, Beitrag, Höchstzahl und Warteliste, Hinweisen und eigenen Fragen. Der öffentliche Link funktioniert ohne Konto, mehrere Teilnehmende auf einmal (Geschwister), angemeldete Eltern wählen ihre Kinder mit den gespeicherten Angaben; danach kommt eine Bestätigungsmail. Organisierende sehen die Liste mit Status und „bezahlt“, als CSV, und können Teilnehmende als Mitglied übernehmen. Eltern melden ihre Kinder bis zur Frist selbst ab.
- Ein Menüpunkt „Verwaltung“ mit Übersichtsseite; die Mitgliederseite steht im Masonry-Layout; Gruppen zeigen auf Wunsch auch die Mitglieder ihrer Untergruppen.
- Verlauf je Person (Gruppen, Haushalte, Status); ein Kind kann in einen eigenen Haushalt ausziehen und behält Gruppen, Anmeldungen und Fotos.
- Vergangene Termine behalten ihre Anmeldungen: „Teilnahme“ mit Anwesenheit und der Zahl der Teilnehmenden in der Liste.
- Orte von Terminen und Adressen mit Vorschlägen aus OpenStreetMap, mit Karte und Link zur Route.
- Mailvorlagen mit Live-Vorschau, genutzt für Rundmails, Anmeldebestätigungen und Einladungen.
- Galerie: Kacheln und Vollbild lassen sich zoomen (Knöpfe, Strg+Mausrad, zwei Finger).
- Rechte je Bereich mit Lesen und Schreiben, als Matrix einzustellen.
- Halstücher: Stufen je Halstuchfarbe, verliehen am Mitglied oder bei einem Termin an mehrere auf einmal.
- Anwesenheit bei Terminen ohne Anmeldung; neue Seite „Mein Verlauf“ mit Halstüchern, Terminen, Gruppen und Haushalten der eigenen Familie.
- Einstellungen → Über diese Installation zeigt die Versionen von App, Server und Datenbank.
- Personen auf Fotos markieren; ob ein Foto öffentlich ist, ergibt sich aus den Markierungen und der Fotoerlaubnis, nie von Hand.
- Änderungsverlauf an Mitgliedern, Terminen, Galerien und Fotos: wer hat wann welches Feld wie geändert.
- Titelbild eines Termins aus seiner Galerie: als Banner, als Vorschaubild im Kalender und, wenn erlaubt, auf der öffentlichen Anmeldeseite.
- Fahrtenbericht an Terminen, auf Wunsch auch auf der öffentlichen Galerie.
- Chronik unter „Fotos“: Jahresübersicht mit Motto, Galerien als Einträge mit Fotowand, Fotodetails (Aufnahmezeit, Kamera, Fotograf*in) und Zeitverschiebung für mehrere Fotos auf einmal. Beim Hochladen werden Aufnahmezeit und Kamera gelesen, und das SMS fragt, wer fotografiert hat.
- Fotos eines Mitglieds: alle Fotos, auf denen es markiert ist; die Familie kann dort die Fotoerlaubnis geben oder zurückziehen.
- Live-Feed bei Terminen: Beiträge mit Fotos und Likes für die Teilnehmenden und ihre Familien, mit Push-Benachrichtigung.
- Kalender gehören zu Gruppen; Kalender lassen sich auf Gruppen beschränken (z. B. „Intern“ nur für die Führungsrunde).
- Anwesenheit bei Gruppenstunden: am Tag abhaken, Tabelle über eine ganze Terminserie, Zähler am Mitglied.
- Verwaltung → Medien; Logins in der App: Registrierungen freigeben, Logins sperren und abmelden, den zweiten Faktor zurücksetzen. Neue Seite „Mein Konto“ mit Benachrichtigungen und Abmeldung vom Newsletter.

### Geändert
- Gruppen-Chips führen zur Seite der Gruppe.
- Am Mitglied steht eine Karte „Haushalt(e)“ mit einem Abschnitt je Haushalt.
- Profilbilder und die Fotowand laden kleinere Bildgrößen und sind dadurch schneller.

### Behoben
- Logins mit einer Rolle, aber ohne verknüpfte Person fehlten unter „Zugänge & Rollen“.
- Bearbeiten-Dialoge sind auch dann gefüllt, wenn die Daten erst spät laden (der Termin-Dialog blieb leer).
- Die Organisationsseite speichert erst, wenn alle Werte geladen sind (vorher konnten Felder leer gespeichert werden).
- Auf Handys öffnet sich die Tastatur nicht mehr von selbst.

## 19.10.2026 · Das neue SMS

### Neu
- Das SMS ist neu gebaut: Anmeldung über das gemeinsame Login der Silberfüchse (Authentik), mehrere Organisationen in einer Installation, Rollen und Rechte je Organisation.
- Übersicht mit der eigenen Familie und den nächsten Terminen.
- Mitglieder: Liste mit Suche und Filtern, Mitgliederseite mit allgemeinen Angaben, Gesundheit, Bankdaten, Notfallkontakten und Haushalten mit beliebig vielen Erziehungsberechtigten.
- Gruppen als Baum mit Mitgliedern und Leitungen.
- Kalender als Liste und Monatsansicht, Terminseite mit Gruppen und Anhängen; Serientermine (wöchentlich, alle zwei Wochen, monatlich), einzeln oder ab einem Termin zu ändern.
- Fundsachen mit Fotos, Suche und den Filtern offen, abgeholt und Archiv.
- Rundmails: schreiben (mit Überschriften, Listen und Links), zur Freigabe vorlegen, freigeben und in BCC versenden; Empfänger sind Gruppen mit ihren Untergruppen, auf Wunsch mit Erziehungsberechtigten und Haushalten.
- Zugänge & Rollen: Logins einladen, mit Personen verknüpfen und Rollen vergeben; neue Logins entstehen nur über Einladungen.
- Galerien für vergangene Termine: Fotos vom Handy oder Computer hochladen, prüfen und als öffentliche Galerie teilen; ein Foto ist nur öffentlich, wenn niemand ohne Fotoerlaubnis darauf zu erkennen ist.
- Profilbilder hochladen und zuschneiden.
- Verwaltung → Dateien: Speicherverbrauch je Bereich und Aufräumen verwaister Dateien.

## Dezember 2025 bis Juli 2026 · Die erste Fassung

- Die erste Fassung des SMS lief auf Firebase, mit Mitgliedern, Gruppen, Terminen, Rundmails und Fundsachen.
- Januar 2026: Anpassungen nach den Erfahrungen aus dem Winterlager 2025.
- Juli 2026: überarbeitete Mitgliederdaten und Termine.
- Am 19.10.2026 hat das neue SMS diese Fassung abgelöst.
