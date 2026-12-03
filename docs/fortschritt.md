# Fortschritt: gemeinsamer Plan (Phase 1)

## Stand

Etappe 0 und Etappe 1 sowie Aufgaben 2.1, 2.2, 4.1, 4.2, 4.3, 4.4 und 5.1 sind erledigt (**Etappe 4 und Etappe 5 abgeschlossen**). Aufgabe 2.3 Schritt 1 und 3 sind erledigt. **WARTET auf den Eigentümer:** Supabase einrichten nach `docs/supabase-einrichtung.md`, danach `npm run supabase:kurztest` (Schritt 4 folgt).
Aufgabe 2.1 (Probe): PGlite 0.6.1 unterstützt RLS, SET ROLE, security definer und Publication, SQL-Tests in 2.2 laufen mit PGlite (Bericht: `.superpowers/sdd/2026-12-02-gemeinsamer-plan/task-2.1-report.md`).

## Erledigt

- Aufgabe 0.1: Werkzeuge aus dem Audit übernommen (cross-spawn, Zeilenenden und Kontrasttest, Oxlint), `CLAUDE.md` und diese Datei angelegt. Tests, Lint, Typprüfung, Audit und `build:pages` sind grün.
- Aufgabe 0.2: Secret-Prüfung (`scripts/geheimnis-pruefung.mjs`, Skript `pruefe:geheimnisse`, mit Test) und Workflow `.github/workflows/pruefung.yml` für Pull Requests; `deploy.yml` baut erst nach bestandener Prüfung. **Restrisiko:** Dass die Workflows auf GitHub laufen, ist unbestätigt, bis ein freigegebener Push es zeigt (lokal nur die Befehle geprüft, YAML von Hand).
- Aufgabe 1.1: Hybride logische Uhr (`src/sync/hlc.ts`) mit Tests erledigt, nächster: Aufgabe 1.2.
- Aufgabe 1.2: Plan in Einträge zerlegen und zusammensetzen (`src/sync/eintraege.ts`, `eintragSchemas.ts`) mit Tests erledigt, Personen über `aktiv` statt Löschmarke, nächster: Aufgabe 1.3.
- Aufgabe 1.3: Regel fürs Zusammenführen (`src/sync/zusammenfuehren.ts`) mit gemeinsamen Testfällen (`zusammenfuehren-faelle.json`, später auch für die SQL-Funktion) und Eigenschaftsprüfung (200 Folgen, fester Seed) erledigt. **Etappe 1 abgeschlossen**, E2E (Gast) grün.
- Aufgabe 2.1: Probe bestätigt PGlite für RLS-Tests (Bericht unter `.superpowers/sdd/…/task-2.1-report.md`).
- Aufgabe 2.2: Migration `supabase/migrations/0001_grundlage.sql` (Tabellen, RLS, `sync_schreiben`, `ping`, `meine_gruppe`, `konto_loeschen`, `testgruppe_leeren`, Rolle `backup_leser`, Publication), `supabase/einrichtung.sql` (Platzhalter) und SQL-Tests mit PGlite (`supabase/tests/`, gemeinsame Merge-Fälle mit der TypeScript-Regel) erledigt.
- Aufgabe 2.3 (Schritt 1 und 3): Einrichtungsanleitung `docs/supabase-einrichtung.md`, `.env.example` (ohne Werte, per `!.env.example` nicht ignoriert), Kurztest `scripts/supabase-kurztest.mjs` (Skript `supabase:kurztest`, Prüfungen a bis g, Exit 0/1/2, Exit 2 lokal geprüft), `@supabase/supabase-js` als Laufzeitabhängigkeit (noch nicht in `src/` verwendet). Das Konto test3 wird von Prüfung (g) verbraucht und muss vor einem Wiederholen neu angelegt werden.
- Aufgabe 3.1: Lokale Sync-Datenbank (`src/sync/lokaleDb.ts`, IndexedDB pro Konto: Einträge, Ausgang, Meta) mit Tests; `wendeAn` atomar, kaputte Uhr wird beim Laden zurückgesetzt.
- Aufgabe 3.2: Abgleich-Motor (`src/sync/syncMotor.ts`) und Testserver im Arbeitsspeicher (`src/sync/transport.ts`, `SpeicherServer`, gleiche Regeln wie `sync_schreiben`); Tests mit zwei Geräten, offline, Uhrabweichung, Pakete zu 500; `wendeAn` hat dafür optionale Parameter für abgelehnte Zeilen und das Entfernen alter Ausgangszeilen.
- Aufgabe 3.3: Supabase-Anbindung (`src/konto/supabase.ts` mit dynamischem Import und `SYNC_VERFUEGBAR`, `src/sync/supabaseTransport.ts` mit Fehlerabbildung offline/anmeldung/server, Realtime-Kanal und Token-Weitergabe); Unit-Tests mit Ersatz-Client, Remote-Test (`*.remote.test.ts`, ohne `.env.local` übersprungen, noch nie gegen das echte Projekt gelaufen). Haupt-Bundle enthält kein "supabase".
- Aufgabe 3.4: Sync-Modus in der App (`src/hooks/syncPlanAktionen.ts` als React-freie Logik mit Tests, `useSyncPlan` als dünner Mantel, `usePlan` mit `modus: 'sync'` und `sync`, `App.tsx` gliedert in `MitBrowser`/`MitServer`/`MitSync`, Löschfrage im Sync-Modus, `letztesBackup` in `meta`). MitSync ist noch nicht erreichbar (Login folgt in 4.1). **Etappe 3 abgeschlossen.**
- Aufgabe 4.1: Konto und Login (`src/konto/konto.ts` als React-freie Logik `KontoDienst` mit Tests, `useKonto.ts` als dünner Mantel, `src/components/Konto.tsx`, Route `konto`, Navigation nur bei `SYNC_VERFUEGBAR`). `App` wählt: angemeldet mit Gruppe → `MitSync` (lazy `SyncWurzel.tsx`, zieht Supabase nach), sonst `MitBrowser`; solange die Sitzung geprüft wird, zeigt die App den Ladehinweis. Abmelden warnt bei offenem Ausgang („Erst synchronisieren“ / „Trotzdem abmelden“). Konto löschen ist ein Platzhalter (4.3). Gast-Bundle ohne Supabase, E2E (Gast) grün. Fix-Runde 1: Start mit Zeitlimit (5 s), offline bleibt man mit der gemerkten Gruppe angemeldet (`urlaubsplaner-letzter-nutzer`), späte Sitzungsereignisse rücken den Stand gerade.
- Aufgabe 4.2: Sync-Status und Plan-Umschalter in der Kopfzeile (`src/components/SyncStatus.tsx` mit Detaildialog, `syncStatusText.ts` als reine Zuordnung mit Test, `abgelehnte()` in `SyncPlanAktionen`/`PlanZustand`). Der Status erscheint nur im Sync-Modus und ersetzt dort die alte Speicheranzeige; der Umschalter (`<select>`, 44 px) war schon da und zeigt sich ab 2 Plänen auch im Gast-Modus. E2E-Prüfung bei 375 px ergänzt (Gast, 2 Pläne, kein Überlauf), 20 E2E grün, Gast-Bundle ohne Supabase.
- Aufgabe 4.3: Konto löschen (`KontoDienst.loescheKonto(bestaetigung)`, Dialog in `Konto.tsx`). Erst Angebot „Vorher Backup speichern“ (`exportiereBackup`, im Sync-Modus die sichtbaren Gruppenpläne), Warnung bei ungesendeten Änderungen, dann `LÖSCHEN` eintippen (Knopf bleibt sonst aus, die Logik lehnt ebenfalls ab). `rpc('konto_loeschen')`; bei Fehler Text („Zum Löschen brauchst du Internet.“ o. ä.) und lokal nichts gelöscht. Nach Erfolg wird lokal so weit wie möglich geräumt (DB, Merkzettel, `signOut({scope:'local'})`), Fehler dabei ändern nichts: Ziel ist immer „gast“. Tests mit nachgebildetem Client, 20 E2E grün, Gast-Bundle ohne Supabase.

- Aufgabe 4.4: CSP, Datenschutz-Seite und Klickflächen. `erzeugeCsp(supabaseUrl?)` in `scripts/csp.ts` (mit Test, ohne Argument genau die bisherige CSP, mit Adresse zusätzlich `https://…` und `wss://…` in `connect-src`, ungültige oder nicht-https-Adresse bricht den Build ab). Datenschutz: Abschnitt „Ohne Anmeldung“ und „Mit Anmeldung (gemeinsam planen)“ (nur bei `SYNC_VERFUEGBAR`), „Dauerhaft speichern (Browser)“ mit Erklärung, „Alle Daten auf diesem Gerät löschen“ mit eigenem Text im Sync-Modus und Warnung samt „Erst synchronisieren“ bei wartenden Änderungen. Backup-Banner kompakt und einzeilig (nur Gast). Knöpfe, Chips und Schalter mindestens 44 px, `overflow-wrap: anywhere` auf den Textseiten. E2E ergänzt (Datenschutz ohne Überlauf bei 375 px, kein Knopf unter 44 px, Banner einzeilig), 38 E2E grün, Gast-Bundle ohne Supabase, `dist/index.html` weiter mit `connect-src 'self'`. **Etappe 4 abgeschlossen.**
- Aufgabe 5.1: Lokale Pläne übernehmen (`src/sync/uebernahme.ts` mit `vorschau` und `uebernahmeAenderungen`, Dialog `src/components/Uebernahme.tsx`, `SyncMotor.schreibeAenderungen`, `SyncPlanAktionen.uebernimm`, `meta.uebernahmeAngeboten`). Wiederholbar ohne Doppelte (Review Focus 5): Feiertage ohne ID bekommen eine feste ID aus Plan-ID, Datum und Name; ein zweiter lokaler Plan mit gleicher ID wird `<id>-2` (wie beim Laden im Gast-Modus); Zusammenführen ergänzt nur Fehlendes mit festen IDs aus dem Inhalt (zwei Geräte erzeugen dieselben Einträge); bei gleicher Plan-ID kommt nur hinzu, was die Gruppe noch nicht hat (der Stand der Gruppe gewinnt, in der Gruppe Gelöschtes bleibt gelöscht). Nur „Als eigenen Plan“ legt absichtlich bei jedem Lauf eine neue Kopie an (im Dialog erklärt). Der Dialog öffnet sich nach dem ersten Abgleich, wenn Gast-Pläne existieren und `uebernahmeAngeboten` fehlt, und setzt das Kennzeichen beim Schließen oder Übernehmen; in Konto gibt es „Lokale Pläne übernehmen“ zum erneuten Öffnen. Gast-Daten werden nur gelesen (`BrowserSpeicher.load`; das kann bei beschädigten Gast-Plänen wie bisher eine Defekt-Kopie ablegen). Tests: Idempotenz, zwei Geräte, Zusammenführen, doppelte IDs, Gast unverändert; Gast-Bundle ohne Supabase, 38 E2E grün. **Etappe 5 abgeschlossen.**

## Nächster Schritt

**Live seit 03.12.2026:** Branch per Fast-Forward nach `main` gemergt (79b7fe6), Deploy grün. Live-CSP erlaubt genau
`https://` und `wss://` des Supabase-Projekts, das Bundle enthält Sync. Repo-Variablen `VITE_SUPABASE_URL` und
`VITE_SUPABASE_KEY` sind gesetzt.

**Offen für den Eigentümer:** `supabase/migrations/0002_ohne_backup_leser.sql` im SQL-Editor ausführen (die erste
Fassung scheiterte an `drop owned by`; die korrigierte entzieht die Rechte gezielt). Ein Login auf der Live-Seite
von Hand ausprobieren. Um den 10.12.2026 prüfen, ob das Projekt dank Ping aktiv bleibt.

Stand 02.12.2026: Etappen 0–5 fertig und reviewt, Supabase eingerichtet, Kurztest 8/8 OK, Realtime-Test grün.
Etappe 7 entfällt bis auf den Ping (siehe unten).

1. **Etappe 6 (Aufgabe 6.1): erledigt am 02.12.2026.** `npm run test:e2e:sync` gegen das echte Projekt: 10/10 grün
   (8 Tests Desktop, 2 Handy, ca. 1,3 min; braucht nur test1/test2). Der einzige Fehler lag im Test selbst: Das Abwählen
   der Vorschläge im Assistenten lief mit `.all()` ins Leere. Offen: Screenshots von Konto-Seite und Sync-Status
   (375/1280, hell/dunkel) ansehen, gern im Abschlussreview. test3 braucht nur `supabase:kurztest`.
2. **Etappe 8 (Review-Fixes, 03.12.2026): erledigt.** Aus dem Review (Bericht `task-8.1-report.md`): I1 Migration 0002 (Rolle `backup_leser` entfernt, Anleitung angepasst; **im echten Projekt noch auszuführen**), I2 Übernahme gelöschter Plan-IDs als Kopie `<id>-neu`, I3 `npm run test:remote` getrennt von `npm test`, I4 `deploy.yml` reicht `VITE_SUPABASE_URL`/`VITE_SUPABASE_KEY` aus `vars.*` durch, Minors M1 (erst abmelden, dann löschen), M2 (unbekannte Typen), M4 (Konto löschen mit echtem Ausgang), M5 (Fehler beim Öffnen der lokalen DB). Offen: M3, M6, M7, M8, M9, M10, Screenshots von Konto/Sync-Status; für den Deploy die Repo-Variablen setzen (nur mit OK) und 0002 ausführen. Alle Prüfungen grün (705 Tests, 38 E2E Gast, 10 E2E Sync).
   Ursprünglich: Abschlussreview des Branches mit Opus (Brief liegt fertig im Ledger: `task-8.1-brief.md`), danach OK des Eigentümers für Push/Merge/Deploy.
   Für den Deploy brauchen GitHub Actions `VITE_SUPABASE_URL` und `VITE_SUPABASE_KEY` (Repo-Variablen), sonst
   baut Pages weiter die Gast-Version.
3. **Um den 10.12.2026:** prüfen, ob das Supabase-Projekt dank Ping noch aktiv ist, und hier eintragen.

## Offen / Entscheidungen des Nutzers

- **Entscheidung 02.12.2026 (Eigentümer): keine Server-Backups.** Aufgabe 7.1 (age-Schlüssel, `DB_URL_BACKUP`, Wiederherstellungstest) entfällt als zu aufwendig für diese App. Das private Repo `urlaubsplaner-backup` enthält nur den täglichen Ping gegen das Pausieren (`ping.yml`, erster Lauf 02.12.2026 grün; Pause-Prüfung nach 8 Tagen offen). Der vorbereitete Backup-Workflow liegt dort in der Git-Historie. Die Datenschutz-Seite nennt keine Server-Backups mehr; Sicherung über „Backup speichern“ in der App.

- Abgelehnte Zeilen im Ausgang verhindern ein sauberes Abmelden (der Ausgang wird nie leer), dann bleibt nur „Trotzdem abmelden“. Später klären, ob abgelehnte Zeilen anders behandelt werden sollen.

- Der Nutzer hat Spec und Plan am 02.12.2026 freigegeben.
- Freigegeben ist die Übernahme der Audit-Aufgaben 1, 2, 3 und 23.
- Der Login läuft mit E-Mail und Passwort. Es werden keine Mails verschickt.
- Kein Push, Merge oder Deploy und keine neuen Repos oder Supabase-Ressourcen ohne ausdrückliches OK.

## Für später

Aus der Spec (Abschnitte 11 und 12), unverändert übernommen.

## 11. Audit-Aufgaben: Einordnung (nichts davon wird ohne Entscheidung umgesetzt)

| Aufgabe | Einordnung | Begründung |
|---|---|---|
| 1 cross-spawn | **übernommen** (freigegeben) | Etappe 0 |
| 2 Kontrasttest/Zeilenenden, 3 Lint | **noch nötig, Vorschlag: in Etappe 0 übernehmen** | Grüne Tests und Lint sind Pflicht der Etappen. Es sind reine Werkzeug-Commits ohne App-Code. |
| 4, 4b Lesefehler, Löschen im lokalen Speicher | **noch nötig für den Gast-Modus, später** | Der Gast-Modus behält `BrowserSpeicher`. Mit Login gilt die neue Speicherlogik. Beim späteren Übernehmen gibt es Konflikte in `usePlan.ts`. |
| 5 neuere und beschädigte Daten | **noch nötig (lokal), für Sync teilweise überholt** | Im Sync bleiben unbekannte Felder erhalten (6.4). |
| 6 beschädigte Pläne reparieren, 8 nur gültige Pläne annehmen | **für Sync überholt** (Prüfung pro Eintrag), **lokal noch nötig, später** | |
| 7 unfertige Eingaben nicht speichern | **noch nötig, hoch, später (direkt nach Phase 1)** | Mit Sync würden ungültige Werte sonst verteilt. Phase 1 fängt das mit der Prüfung vor dem Senden nur ab. |
| 9 eindeutige Plan-IDs | **teilweise in Phase 1** (bei der Übernahme), sonst später | |
| 10, 11, 12, E1 Server-Modus | **überholt, falls der Server-Modus später entfällt**, sonst später | |
| 13, 14 (E2), 15 (E3/E4), 16, 17, 19, 20, 21, 22 | **noch nötig, unabhängig, später** | Rechenregeln und Oberfläche, nicht vom Sync berührt. |
| 18 Datenschutz-Seite und Druck | **später**, die Datenschutz-Seite wird in Etappe 4 ohnehin überarbeitet (Umbruch der Lizenzzeile dort klein mitnehmen?) | |
| 23 Prüfung für Pull Requests | **Vorschlag: in Etappe 0** | Etappen ohne Prüfung in CI wären riskant. |
| 24 V4/V5/V7 | V4 mit Login **überholt**, lokal später. V5, V7 später | |
| 25 PDF, 26 Abschluss | **später** | |

## 12. App-Überarbeitung (Handy 375 px und Desktop)

Quelle: automatische Sichtprüfung am 02.12.2026 auf dem Pages-Build von `11fd52d` mit Playwright und Edge, bei 375×812 und 1280×800, hell und dunkel. Es gab keine Konsolenfehler, und die Ladezeit lag lokal bei etwa 0,1–0,2 s. Nur 3 der Screenshots wurden von Auge angesehen, der Rest wurde über Messwerte im DOM geprüft. **P1** = in Phase 1 (passt zum Ziel oder ist klein), **später** = Liste für Phase 2.

| Prio | Befund | Wo | Aufwand | Wann |
|---|---|---|---|---|
| Hoch | Die Texte auf der Datenschutz-Seite („kein Konto, kein Server, alles auf diesem Gerät“), das Backup-Banner und „Alle Daten löschen“ stimmen mit Login nicht mehr. Sie müssen nach lokalem und gemeinsamem Plan getrennt werden. | Datenschutz, Banner in `App.tsx` | mittel | **P1** (Etappe 4) |
| Hoch | Bei 375 px lässt sich die Datenschutz-Seite seitlich verschieben (389 px), weil die Lizenz-URL nicht umbricht (= Audit Nr. 11). | `Datenschutz.tsx` / `styles.css` | klein | **P1** (die Seite wird ohnehin überarbeitet) |
| Hoch | Klickflächen unter 44 px: Knöpfe 42 px, Wochentags-Chips 34×40, Variantenumschalter 40×42, Kalendertage 39–42 | `styles.css` | klein | **P1** (Mindesthöhe auf 44 px heben, Kalendertage bleiben) |
| Mittel | Die Kopfzeile zeigt nur den Plannamen, wechseln kann man nur in den Einstellungen. Vorschlag: Die Kopfzeile wird zum Plan-Umschalter mit Sync-Symbol. | Kopfzeile `App.tsx` | mittel | **P1** (Platz für den Sync-Status, 6.7) |
| Mittel | Ein Eintrag „Konto“ fehlt. Vorschlag: eigener Navigationspunkt auf dem Desktop, unter *Mehr* auf dem Handy, dazu ein Chip für Konto und Sync in der Seitenleiste. | Navigation | mittel | **P1** (Etappe 4) |
| Mittel | Das Backup-Banner schiebt den Inhalt auf dem Handy schon beim ersten Besuch um etwa 170 px nach unten. Mit Login wird es bei gemeinsamen Plänen ausgeblendet, für Gäste kompakter. | Übersicht | klein | **P1** |
| Mittel | Die Monatsübersicht wird auf dem Handy rechts abgeschnitten, ohne Hinweis, dass man scrollen kann. | Übersicht | klein–mittel | später |
| Mittel | Ein Toast verdeckt kurz Inhalte und die Navigation. Er sollte über der unteren Leiste stehen. | Übersicht, Handy | klein | später |
| Mittel | Die Einstellungen sind sehr lang (13 Feiertage, 8 Ferienblöcke als Formularzeilen). Vorschlag: zum Aufklappen mit Sprungmarken. | Einstellungen | mittel | später |
| Mittel | Ein dauerhafter Hinweis „Du kannst mehrere Pläne anlegen …“ | Einstellungen | klein | später |
| Mittel | Fokus-Reihenfolge nach einem Routenwechsel ist auffällig, beim Banner ist möglicherweise kein Fokusring zu sehen (unsicher). | Übersicht | klein | später (vorher von Hand prüfen) |
| Niedrig | Die Sonne in der Begrüßungskarte überdeckt auf dem Handy Text. | Übersicht | klein | später |
| Niedrig | Die Personenkarten auf dem Handy sind sehr lang. Vorschlag: „Rechnung zeigen“ zum Aufklappen. | Übersicht | mittel | später |
| Niedrig | „Speicher-Status“ ist unverständlich formuliert. | Datenschutz | klein | **P1** (mit der Überarbeitung der Seite) |
| Niedrig | 372 Tab-Stopps im Kalender (= Audit S3) | Kalender | mittel | später |


## Sync-Oberfläche angesehen (Aussehen-Test)

- Neuer Test `e2e-sync/aussehen.spec.ts`: Konto-Seite (abgemeldet, angemeldet), Sync-Status (synchron, offline), Übernahme-Dialog und Konto-löschen-Dialog (nur geöffnet, nie bestätigt) bei 375 und 1280 px, hell und dunkel. Bilder liegen in `e2e/screenshots/sync-*.png` (git-ignoriert). Geprüft wird außerdem, dass Buttons und Eingabefelder mindestens 44 px hoch sind und es bei 375 px keinen seitlichen Überlauf gibt.
- Ergebnis nach Durchsicht aller 28 Bilder: keine abgeschnittenen Texte, keine Überlappungen, Kontrast im Dunkelmodus gut, Texte deutsch und im App-Ton. Keine Änderung an CSS oder Komponenten nötig.

## Minors M3, M6, M7, M8, M10 (Review Task 8.1)

- M3: Abmelden blockiert nur bei wartenden Änderungen. Liegen nur abgelehnte im Ausgang, kommt ein ruhiger Hinweis mit „Verwerfen und abmelden“ oder „Abmelden, ohne zu verwerfen“. Im Abgleich-Dialog gibt es „Abgelehnte verwerfen“ (entfernt die Zeilen samt lokalem Eintrag, setzt den Merkpunkt zurück, der Serverstand wird neu geholt). Tests in `konto.test.ts` und `syncPlanAktionen.test.ts`.
- M6: bewusst nicht umgesetzt. Feste Feiertags-IDs würden mit „Gelöschtes bleibt gelöscht“ kollidieren: Ein später wieder angelegter Feiertag mit gleichem Datum und Namen (Bundesland zurückgewechselt, Neujahr in beiden Ländern) bliebe unsichtbar. Das seltene Doppelt bei gleichzeitigem Wechsel zweier Geräte bleibt, Kommentar in `syncMotor.aendere`.
- M7: Randfall (Uhr mehr als 24 h falsch, Zeile aus anderem Grund abgelehnt) im Code dokumentiert, kein Eingriff.
- M8: Hinweise „überholt“ in Spec 6.8, 6.9 und Tabelle 7.
- M10: `vite.config.ts` importiert `./scripts/csp.ts`, Warnung weg.
