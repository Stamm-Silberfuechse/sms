# Kassenbuch und Beiträge

Das **Kassenbuch** ist für die Kasse und die Kassenprüfung. Welche Teile du siehst, hängt von deinen Rechten ab
(`ledger.read`, `ledger.write`, `ledger.approve`, `fees.write`).

Es ist in acht Bereiche geteilt: **Offene Punkte**, **Buchungen** (mit Vorlagen und Kategorien), **Konten** (mit Kontoauszügen und Bankimport),
**Aktionen & Fahrten**, **Erstattungen**, **Beiträge** (Beiträge & Gebühren, Beitragsjahre, Lastschriften), **Haushaltsplan** und
**Abschluss** (Kassensturz, Jahresabschluss, Kassenbericht).

## Buchungen und Belege

- Einnahmen und Ausgaben mit Konto, Kategorie und **Beleg** (Foto oder PDF).
- Entwürfe werden von einer zweiten Person **freigegeben** (Vier-Augen-Prinzip).
- **Aktionen und Fahrten** bündeln Buchungen; die App rechnet Kosten je Person und einen empfohlenen Teilnahmebeitrag aus.
- Budgets, Vorlagen für wiederkehrende Buchungen, Kontoauszüge, Bargeldzählungen.
- Jahresbericht als PDF und Export für die Kassenprüfung.

## Bankimport

Unter **Konten → Bankimport** liest du die Umsätze aus dem Online-Banking ein: als **CSV**-Export (Sparkasse, Volksbank, DKB, ING und
andere), **CAMT.053** (XML) oder **MT940**. Wähle das Konto und die Datei. Vorgemerkte Umsätze werden übersprungen, und Zeilen, die
schon einmal importiert wurden, erkennt das SMS wieder. Überschneiden sich zwei Exporte, entstehen also keine doppelten Zeilen.

Eine importierte Zeile ist noch keine Buchung. Für jede offene Zeile entscheidest du:

- **Verknüpfen:** Gibt es schon eine Buchung mit gleichem Konto, gleicher Richtung und gleichem Betrag (bis sieben Tage
  auseinander), schlägt das SMS sie vor. Ein Klick verbindet beide.
- **Entwurf:** Aus der Zeile wird ein Entwurf mit Datum, Betrag und Text (Gegenseite und Verwendungszweck), auf Wunsch gleich
  mit Kategorie. Aufteilung, Beleg und Buchen folgen wie gewohnt unter Buchungen. Mehrere Zeilen ohne Vorschlag legst du mit
  einem Klick als Entwürfe an.
- **Ignorieren:** etwa für Umsätze, die nicht ins Kassenbuch gehören.

Bei eingehenden Zahlungen schlägt das SMS außerdem offene **Beiträge und Teilnahmegebühren** mit demselben Betrag vor. Ob ein
Vorschlag passt, hängt davon ab, ob Name, „Beitrag“, Termin oder Jahr im Verwendungszweck stehen. Wer die Bankdaten der
Mitglieder sehen darf, bekommt auch Treffer über die IBAN. Ist die Buchung gebucht, ordnet ein Klick auf den Vorschlag die
Zahlung der Forderung zu.

Liefert die Datei einen Kontostand (CAMT, MT940), zeigt **Importe und Abgleich** ihn neben dem Stand im Kassenbuch am selben
Tag. Eine Differenz heißt: Es fehlen Buchungen, oder sie sind noch nicht gebucht. Offene Zeilen erscheinen unter **Offene Punkte**.

Die Datei selbst wird nicht gespeichert, nur ihre Zeilen. Die IBAN der Gegenseite liegt verschlüsselt in der Datenbank, angezeigt
werden nur ihre letzten vier Zeichen.

## Auslagen

Unter **Auslagen** reichen Mitglieder ihre Ausgaben mit Beleg und Bankverbindung ein; die Kasse erstattet sie.

## Beiträge und Lastschrift

- **Beitragsjahre** mit Monaten je Mitglied; offene Beiträge und Teilnahmegebühren stehen unter **Beiträge → Beiträge & Gebühren**.
- **SEPA-Lastschrift** (pain.008) für Beiträge, für Termine oder frei zusammengestellt. Die Gläubiger-Angaben stehen beim
  Bankkonto, auf das eingezogen wird (**Konten** → Konto bearbeiten → Lastschriften), die Mandate bei den Mitgliedern im Abschnitt
  **Bankverbindung**. Gibt es mehrere solche Konten, wählst du beim Erstellen eins; beim Verbuchen ist es schon eingetragen.
- Ein Lauf, der noch nicht gebucht ist, lässt sich innerhalb von 7 Tagen löschen, danach nur noch **stornieren** (mit Grund).
