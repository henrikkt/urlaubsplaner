# Supabase einrichten (Anleitung für den Eigentümer)

Diese Anleitung legt das Supabase-Projekt für den gemeinsamen Plan an. Sie dauert etwa 30 bis 45 Minuten.
Die Menünamen im Dashboard ändern sich gelegentlich. Wo ein Name abweichen kann, steht „heißt je nach Version …“.
Wenn etwas anders aussieht, such den Begriff in der Suche des Dashboards oder lies unter „Wenn etwas schiefgeht“ nach.

Was du brauchst: ein GitHub-Konto oder eine E-Mail-Adresse für die Anmeldung bei Supabase, einen Passwortmanager und dieses Repo auf deinem Rechner.

## Was ist öffentlich, was bleibt geheim?

| Wert | Darf öffentlich sein? | Wohin damit |
|---|---|---|
| Project URL (`https://….supabase.co`) | ja | `.env.local`, später GitHub-Variable |
| Publishable Key (in älteren Projekten „anon key“) | ja, er ist für den Browser gedacht | `.env.local` |
| Datenbank-Kennwort | **nie weitergeben** | nur Passwortmanager |
| Kennwort der Rolle `backup_leser` | **nie weitergeben** | Passwortmanager, später GitHub-Secret |
| Secret Key / `service_role`-Key | **nie weitergeben, wird gar nicht gebraucht** | nirgends eintragen |
| Kennwörter der Konten (Eigentümer, Partnerin, test1 bis test3) | **nie weitergeben** | Passwortmanager |

Echte E-Mail-Adressen und Kennwörter kommen nie ins Repo. `.env.local` wird von Git ignoriert.

## 1. Organisation und Projekt anlegen

1. Öffne <https://supabase.com/dashboard> und melde dich an.
2. Lege eine **neue Organisation** an (links oben beim Organisationsnamen, dann „New organization“; heißt je nach Version auch „Create organization“). Nimm eine eigene, getrennt von anderen Projekten, Name zum Beispiel `urlaubsplaner`. Plan: **Free**.
3. In der neuen Organisation: „New project“. Eintragen:
   - Name: `urlaubsplaner`
   - Database Password: Knopf „Generate a password“ und das Kennwort **sofort im Passwortmanager speichern** (Eintrag „Supabase urlaubsplaner Datenbank“). Es lässt sich später nur zurücksetzen, nicht anzeigen.
   - Region: **Frankfurt (eu-central-1)**, steht als „Central EU (Frankfurt)“ unter Europa.
   - Weitere Optionen (falls gefragt): Data API an lassen. „Enable automatic RLS“ ist egal, die Migration regelt das selbst.
4. „Create new project“ und warten, bis das Projekt bereit ist (1 bis 2 Minuten).

## 2. Anmeldung einstellen

Menü links: **Authentication**. Dort gibt es je nach Version die Unterpunkte **Sign In / Providers** (früher „Providers“ und „Settings“).

1. Beim Provider **Email**: muss **eingeschaltet** sein.
2. **„Confirm email“ ausschalten.** (Es werden keine Mails verschickt.)
3. **„Allow new users to sign up“ ausschalten.** Heißt je nach Version „Enable sign ups“ oder umgekehrt „Disable signups“ (dann den Schalter einschalten). Wichtig: Danach kann sich niemand selbst registrieren.
4. **Minimum password length** auf **12** setzen. Das steht je nach Version bei den Einstellungen des Providers Email oder unter „Sign In / Providers“ im Bereich „Password“ bzw. „Attack Protection“.
5. „Save“ drücken, falls es einen Speichern-Knopf gibt. Alle anderen Anmeldearten (Google, GitHub, anonyme Anmeldung usw.) bleiben **aus**.

## 3. Datenbank vorbereiten (Migration)

1. Menü links: **SQL Editor**, dann „New query“.
2. Öffne im Repo die Datei `supabase/migrations/0001_grundlage.sql`, kopiere den **ganzen Inhalt** und füge ihn im Editor ein.
3. **Run** drücken (oder Strg+Enter). Erwartet: „Success. No rows returned“.
4. Kontrolle: Menü **Table Editor**. Es müssen die Tabellen `gruppen`, `mitglieder` und `eintraege` erscheinen, jeweils mit dem Hinweis „RLS enabled“.

Die Migration nur **einmal** ausführen. Ein zweiter Lauf bricht mit „already exists“ ab und ändert nichts.

## 4. Fünf Konten anlegen

Menü links: **Authentication**, dann **Users**, Knopf **Add user**, dann „Create new user“.

Lege diese fünf Konten an. Jedes mit **„Auto Confirm User“ angehakt** und einem **starken Kennwort** (mindestens 12 Zeichen, vom Passwortmanager erzeugt und dort gespeichert):

| Konto | Adresse |
|---|---|
| Eigentümer | deine echte Adresse |
| Partnerin | die echte Adresse der Partnerin |
| test1 | eine erfundene Testadresse, z. B. `test1@example.org` |
| test2 | eine erfundene Testadresse, z. B. `test2@example.org` |
| test3 | eine erfundene Testadresse, z. B. `test3@example.org` |

Die Testadressen müssen nicht existieren, es wird nie eine Mail verschickt. `test3` wird im Kurztest absichtlich gelöscht (siehe Abschnitt 8) und bekommt keine Gruppe.

## 5. Gruppen und Mitglieder eintragen

1. **SQL Editor**, dann „New query“.
2. Öffne die Datei `supabase/einrichtung.sql` und kopiere den Inhalt in den Editor.
3. Ersetze **nur im Editor** die Platzhalter durch die Adressen aus Schritt 4:
   - `<EMAIL_1>` = deine Adresse, `<EMAIL_2>` = Adresse der Partnerin
   - `<TEST_EMAIL_1>` = Adresse von test1, `<TEST_EMAIL_2>` = Adresse von test2
4. **Run**. Unten erscheint eine Tabelle: Gruppe `Wir` mit euch beiden, Gruppe `__test__` mit test1 und test2. Stimmt das, ist es richtig.
5. **Speichere nichts davon.** Die Datei im Repo behält ihre Platzhalter. Die ausgefüllte Abfrage schließt du ungespeichert oder löschst sie aus der Liste der gespeicherten Abfragen.

Das Skript lässt sich gefahrlos wiederholen.

## 6. Kennwort für die Backup-Rolle setzen

1. **SQL Editor**, dann „New query“.
2. Erzeuge im Passwortmanager ein langes Kennwort (30 Zeichen oder mehr, am besten nur Buchstaben und Ziffern, damit keine Anführungszeichen stören).
3. Führe aus (Kennwort einsetzen, die Anführungszeichen bleiben stehen):

```sql
alter role backup_leser with password 'HIER-DAS-KENNWORT';
```

4. Speichere das Kennwort im Passwortmanager unter „Supabase urlaubsplaner backup_leser“. Schließe die Abfrage danach ungespeichert.

## 7. URL und Schlüssel in `.env.local` eintragen

1. **Project URL**: Menü **Project Settings** (Zahnrad unten links), dann **Data API** (heißt je nach Version „API“). Dort steht „Project URL“.
2. **Publishable Key**: Project Settings, dann **API Keys** (je nach Version im selben Bereich wie „API“). Nimm den **Publishable key** (beginnt mit `sb_publishable_`). In älteren Projekten heißt er „anon public“. **Nicht** den „Secret key“ und nicht den `service_role`-Key kopieren.
3. Kopiere im Hauptordner des Projekts `.env.example` nach `.env.local` und fülle alle Werte aus:

```
VITE_SUPABASE_URL=https://DEINE-PROJEKT-KENNUNG.supabase.co
VITE_SUPABASE_KEY=sb_publishable_…
SYNC_TEST1_EMAIL=test1@example.org
SYNC_TEST1_PASSWORT=…
SYNC_TEST2_EMAIL=test2@example.org
SYNC_TEST2_PASSWORT=…
SYNC_TEST3_EMAIL=test3@example.org
SYNC_TEST3_PASSWORT=…
```

Ohne Anführungszeichen und ohne Leerzeichen um das Gleichheitszeichen. `.env.local` nie committen oder weitergeben. Git ignoriert die Datei. Prüfe mit `git status`, dass sie dort nicht auftaucht.

## 8. Kurztest ausführen

Im Hauptordner des Projekts:

```
npm run supabase:kurztest
```

Erwartet: acht Zeilen `OK` für (a) bis (h) und am Ende „Alle Prüfungen in Ordnung.“

| Prüfung | Was sie zeigt |
|---|---|
| (a) | Das Projekt antwortet (`ping`) |
| (b) | Ohne Anmeldung sieht man nichts und kann nichts schreiben |
| (c) | Selbstregistrierung ist gesperrt |
| (d) | test1 kann sich anmelden und ist in der Gruppe `__test__` |
| (e) | Schreiben nur über `sync_schreiben`, test2 sieht den Eintrag, direktes Einfügen scheitert |
| (f) | test3 (in keiner Gruppe) sieht keine Gruppe und keine Einträge, Schreiben wird abgelehnt |
| (g) | `testgruppe_leeren` räumt auf |
| (h) | `konto_loeschen` löscht das Konto test3 wirklich |

Das Skript gibt nie Adressen, Schlüssel oder Kennwörter aus. Exit-Code 0 = alles in Ordnung, 1 = mindestens ein `FEHLER`, 2 = `.env.local` fehlt oder ist unvollständig.

### Kurztest wiederholen

Prüfung (h) verbraucht das Konto test3. Beim nächsten Lauf meldet das Skript (f) und (h) als `ÜBERSPRUNGEN`, aber nur wenn die Anmeldung mit „Invalid login credentials“ scheitert. Jeder andere Anmeldefehler ist ein `FEHLER`. Alles andere läuft normal. Sollen (f) und (h) wieder laufen, lege test3 neu an: Authentication, Users, Add user, dieselbe Adresse und dasselbe Kennwort wie in `.env.local`, „Auto Confirm User“ angehakt, **ohne** Gruppe.

## Wenn etwas schiefgeht

- **Migration bricht ab:** Die Fehlermeldung nennt die Zeile. „already exists“ heißt, sie lief schon. Melde sonst die Meldung (ohne Adressen und Kennwörter). Solange noch keine echten Daten drin sind, kannst du die Tabellen im Table Editor löschen und die Migration neu ausführen.
- **Add user meldet, das Kennwort sei zu kurz:** Kennwort auf mindestens 12 Zeichen verlängern (Einstellung aus Schritt 2).
- **(d) FEHLER „Anmeldung fehlgeschlagen“:** Adresse oder Kennwort in `.env.local` passen nicht zum Konto, oder „Auto Confirm User“ war nicht angehakt. Dann das Konto löschen und neu anlegen.
- **(d) FEHLER „keine Gruppe“:** Schritt 5 lief mit falschen Adressen. Mit den richtigen erneut ausführen.
- **(c) FEHLER:** Sign-ups sind noch an. Schritt 2, Punkt 3 prüfen.
- **(b) FEHLER:** Die Migration lief nicht vollständig. Im Table Editor prüfen, ob überall „RLS enabled“ steht, und melden.
- **Viele Anfragen scheitern mit „rate limit“:** Ein paar Minuten warten und noch einmal starten.
- **Exit 2:** `.env.local` fehlt oder hat leere Werte (Schritt 7).
- **Ein geheimer Wert wurde versehentlich öffentlich:** URL und Publishable Key sind unkritisch. Datenbank-Kennwort, `backup_leser`-Kennwort oder einen Secret Key sofort im Dashboard zurücksetzen (Project Settings, Database bzw. API Keys).
