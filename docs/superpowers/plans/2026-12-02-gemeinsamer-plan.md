# Gemeinsamer Plan (Phase 1) – Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Ziel:** Zwei eingeladene Konten bearbeiten dieselben Pläne gleichzeitig und offline. Gäste ohne Login nutzen die App wie bisher.

**Architektur:** Die Oberfläche arbeitet weiter mit dem unveränderlichen `Plan`-Objekt. Eine Sync-Schicht (`src/sync/`) zerlegt jede Änderung per Vergleich in Feldänderungen an einzelnen Einträgen, versieht sie mit HLC-Zeitstempeln, legt sie in einer lokalen IndexedDB ab und gleicht sie im Hintergrund mit einer Supabase-Tabelle `eintraege` ab. Zusammengeführt wird Feld für Feld, die letzte Änderung gewinnt. Gelöschte Einträge werden nur markiert. Gelesen wird unter RLS, geschrieben nur über die security-definer-Funktion `sync_schreiben`.

**Tech Stack:** React 19, Vite 8, TypeScript 7, zod 4, Vitest 5, Playwright (Edge), `@supabase/supabase-js` (neu, Laufzeit, nur per `import()`), `@electric-sql/pglite` (neu, nur Tests), Oxlint, GitHub Actions, `age`.

**Spec:** `docs/superpowers/specs/2026-12-02-gemeinsamer-plan-design.md` (freigegeben am 02.12.2026). Executors lesen Spec und Plan.

## Global Constraints

- Gearbeitet wird nur auf dem Branch `gemeinsamer-plan` im Hauptordner `C:\VSClaude\urlaubsplanung`. **Nie** in `.claude/worktrees/` arbeiten, den Audit-Branch nie verändern (Cherry-Picks *von* dort sind erlaubt). `data/` und `backup/` weder lesen noch ändern.
- **Kein Push, Merge oder Deploy** und kein Anlegen von Repos oder Supabase-Ressourcen ohne ausdrückliches OK des Nutzers.
- **Vitest immer mit großem Laufwerksbuchstaben starten:** in PowerShell `Set-Location C:\VSClaude\urlaubsplanung`, in Bash `cd /C/VSClaude/urlaubsplanung`. Bei `c:\…` lädt Vitest doppelt, und alle Dateien brechen mit `Cannot read properties of undefined (reading 'config')` ab.
- Nach jeder Aufgabe müssen grün sein: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build:pages`. Ab Aufgabe 0.2 zusätzlich `node scripts/geheimnis-pruefung.mjs`. Vor jedem Etappen-Commit läuft `npm run test:e2e` (Gast-Modus).
- Das Repo ist **öffentlich**. Keine echten Namen, E-Mail-Adressen, Plandaten oder Schlüssel in Code, Tests, Fixtures, Commits oder Doku. Testnamen sind erfunden („Alex“, „Sam“), Testadressen stehen nur in `.env.local`.
- Erlaubte Umgebungsvariablen im Build: `VITE_SUPABASE_URL` und `VITE_SUPABASE_KEY` (der publishable/anon-Schlüssel, **kein** Secret). Der Name `service_role` oder `sb_secret_` darf in `src/` nie vorkommen.
- Der Gast-Modus bleibt unverändert: Die IndexedDB `urlaubsplaner`, `BrowserSpeicher` und das Planschema `PLAN_SCHEMA = 3` werden nicht geändert. Der Server-Modus (`VITE_STORAGE_MODE=server`) bleibt ebenfalls unverändert.
- Ohne gesetztes `VITE_SUPABASE_URL` enthält der Build **keinen** Login-Einstieg, und die CSP bleibt genau wie heute (`connect-src 'self'`).
- Code, Kommentare und Oberflächentexte sind deutsch, im Ton „Sommer & Sonne“. Klickflächen sind mindestens 44 px groß.
- Nach jeder Aufgabe wird `docs/fortschritt.md` fortgeschrieben (Stand, nächste Aufgabe, offene Punkte).
- Commits enden mit `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Unter-Agenten bekommen `model: sonnet`, das Abschlussreview des Branches `opus`.

## Review Focus

1. **Gleichzeitiges Bearbeiten eines Blocks über verschiedene Felder:** A ändert `notiz`, B ändert `status_p2`. Danach müssen beide Werte auf beiden Geräten stehen. → Test in Aufgabe 3.2 (`zwei Geräte, verschiedene Felder`).
2. **Referenz, die durch ein gleichzeitiges Löschen ins Leere zeigt:** B löscht die Variante X, während A einen Block in X anlegt. Der Plan muss sichtbar bleiben, der Block wird geparkt (`AUS`) und ein Hinweis erscheint. Der Plan wird nicht aussortiert. → Test in Aufgabe 1.2 (`haengende Variante wird geparkt`).
3. **Offline gemachte Änderungen nach einem App-Neustart:** Sie liegen im Ausgang und werden nach dem Neustart gesendet, ohne dass etwas verloren geht. → Test in Aufgabe 3.1 (`ausgang ueberlebt neues Oeffnen`).
4. **Abmelden mit wartenden Änderungen:** Die App warnt und löscht erst nach Bestätigung oder erfolgreichem Sync. → Test in Aufgabe 4.1 (`abmelden warnt bei offenem ausgang`).
5. **Übernahme zweimal ausgeführt (zweites Gerät, gleiches Backup):** Sie erzeugt keine doppelten Pläne oder Blöcke. → Test in Aufgabe 5.1 (`uebernahme ist idempotent`).

## Dateistruktur

| Datei | Verantwortung |
|---|---|
| `src/sync/hlc.ts` | Hybride logische Uhr: erzeugen, empfangen, vergleichen |
| `src/sync/eintraege.ts` | Typen `Eintrag`/`Aenderung`, Felder pro Typ, `zerlegePlan`, `diffPlan`, `setzePlaeneZusammen` |
| `src/sync/eintragSchemas.ts` | zod-Schemas pro Eintragstyp (aus `src/lib/schema.ts` abgeleitet) |
| `src/sync/zusammenfuehren.ts` | `fuehreZusammen` (Regel für einzelne Felder, Löschmarkierung) |
| `src/sync/zusammenfuehren-faelle.json` | gemeinsame Testfälle für TypeScript und SQL |
| `src/sync/lokaleDb.ts` | IndexedDB `urlaubsplaner-sync-<userId>`: eintraege, ausgang, meta |
| `src/sync/transport.ts` | Schnittstelle `SyncTransport` und `SpeicherServer` (Server im Arbeitsspeicher für Tests) |
| `src/sync/supabaseTransport.ts` | `SyncTransport` über supabase-js (rpc, select, Realtime) |
| `src/sync/syncMotor.ts` | Senden/Abrufen, Auslöser, Wiederholungen, Status, Sperre über Tabs hinweg |
| `src/sync/uebernahme.ts` | lokale Pläne in die Gruppe übernehmen (rein, testbar) |
| `src/konto/supabase.ts` | Supabase-Client erst bei Bedarf erzeugen (`import()`), Konfiguration aus `import.meta.env` |
| `src/konto/konto.ts` | `useKonto()`: Sitzung, Gruppe, anmelden, abmelden, Kennwort, Konto löschen |
| `src/hooks/useSyncPlan.ts` | `PlanZustand` für angemeldete Nutzer |
| `src/components/Konto.tsx` | Konto-Seite (Login, Kennwort, Abmelden, Löschen, Übernahme) |
| `src/components/SyncStatus.tsx` | Statusanzeige in der Kopfzeile und Detailansicht |
| `src/components/Uebernahme.tsx` | Dialog „lokale Pläne übernehmen“ |
| `supabase/migrations/0001_grundlage.sql` | Tabellen, RLS, Funktionen, Rolle, Publication |
| `supabase/einrichtung.sql` | Gruppe und Mitglieder anlegen (Platzhalter) |
| `supabase/tests/*.test.ts` | RLS- und Merge-Tests mit PGlite |
| `scripts/geheimnis-pruefung.mjs` | sucht nach Secrets in den versionierten Dateien |
| `scripts/supabase-kurztest.mjs` | Kurztest gegen das echte Projekt |
| `e2e-sync/*.spec.ts`, `playwright.sync.config.ts` | E2E mit zwei Nutzern gegen das echte Projekt |
| `docs/supabase-einrichtung.md` | Anleitung für den Nutzer |
| `docs/fortschritt.md`, `CLAUDE.md` | Stand zum Weitermachen |
| `../urlaubsplaner-backup/` (eigenes Repo, außerhalb) | Backup-Workflow, Ping, age, Wiederherstellung |

---

## Etappe 0: Grundlage

### Task 0.1: Werkzeuge aus dem Audit übernehmen, Arbeitsdokumente anlegen

**Files:** Cherry-Picks `b503014` (cross-spawn), `bd152c6` (`.gitattributes` und Kontrasttest), `dfb08db` (Oxlint). Create: `CLAUDE.md`, `docs/fortschritt.md`.

- [ ] **Step 1:** Ausgangslage messen: `npm test` aus `C:\…` meldet `1 failed | 12 passed` (kontrast.test.ts). `npm audit --audit-level=critical` hat einen Exit-Code ungleich 0.
- [ ] **Step 2:** `git cherry-pick -x b503014 bd152c6 dfb08db`, danach `npm ci`. Bei einem Konflikt anhalten und den Nutzer fragen.
- [ ] **Step 3:** Prüfen: `npm test` → 13/13 Dateien grün. `npm run lint` → Exit 0. `npm audit --audit-level=critical` → Exit 0. `npm run typecheck` und `npm run build:pages` → Exit 0. `git diff --stat main -- src server` zeigt nur `src/test/kontrast.test.ts`.
- [ ] **Step 4:** `CLAUDE.md` anlegen (höchstens 60 Zeilen): Zweck der App, Modi (Gast/Sync/Server), Befehle, Regel für den Laufwerksbuchstaben, Global Constraints in Kurzform, Verweise auf Spec, Plan und `docs/fortschritt.md`, Hinweis auf den Audit-Worktree (tabu). `docs/fortschritt.md` mit den Abschnitten `Stand`, `Erledigt`, `Nächster Schritt`, `Offen / Entscheidungen des Nutzers`, `Für später`. Die Einordnung der Audit-Aufgaben aus Spec 11 und die Sichtprüfung aus Spec 12 werden hineinkopiert.
- [ ] **Step 5:** Commit `Etappe 0: Werkzeuge aus dem Audit übernehmen, CLAUDE.md und Fortschritt`.

### Task 0.2: Secret-Prüfung und Prüfung für Pull Requests (Audit-Aufgabe 23)

**Files:** Create: `scripts/geheimnis-pruefung.mjs`, `scripts/geheimnis-pruefung.test.ts`, `.github/workflows/pruefung.yml`. Modify: `.github/workflows/deploy.yml`, `vite.config.ts` (test.include enthält schon `scripts/**`), `package.json` (Skript `pruefe:geheimnisse`).

**Interfaces:** Produces `findeGeheimnisse(dateien: { pfad: string; inhalt: string }[]): { pfad: string; zeile: number; muster: string }[]`. Ruft man das Skript ohne Argumente auf, liest es `git ls-files`, ohne `package-lock.json` und ohne Binärdateien. Exit 1 bei Treffern.

- [ ] **Step 1: Test schreiben:** `findeGeheimnisse` findet je ein Beispiel für JWT (`eyJ…\.eyJ…\.…`, mindestens 100 Zeichen), `sb_secret_…`, `service_role` in einer Datei unter `src/`, `postgres(ql)?://user:pass@`, `AGE-SECRET-KEY-1…` und `-----BEGIN … PRIVATE KEY-----`. Es findet **nichts** bei `sb_publishable_…`, bei `service_role` in `supabase/**` oder `docs/**` und beim Wort `Kennwort`.
- [ ] **Step 2:** Test ausführen, er muss scheitern. Dann umsetzen, danach muss er bestehen. `node scripts/geheimnis-pruefung.mjs` auf dem Repo → Exit 0.
- [ ] **Step 3:** `pruefung.yml`: Auslöser `pull_request`, `push` auf Branches außer `main` und `workflow_call`. `permissions: contents: read`, gleiche Versionen von Node und Actions wie in `deploy.yml`, `persist-credentials: false`. Schritte: `npm ci`, `npm audit --audit-level=critical`, `npm run typecheck`, `npm run lint`, `npm test`, `node scripts/geheimnis-pruefung.mjs`, `npm run build:pages`, `npx playwright install --with-deps chromium`, `PW_CHANNEL= npm run test:e2e`. `deploy.yml`: Der Build-Job hängt per `needs` an `pruefung` (`uses: ./.github/workflows/pruefung.yml`).
- [ ] **Step 4:** Alle Befehle außer der Playwright-Installation lokal ausführen, alle mit Exit 0. Das YAML von Hand prüfen. Dass der Workflow auf GitHub läuft, ist bis zum freigegebenen Push ein **Restrisiko**. In `docs/fortschritt.md` vermerken.
- [ ] **Step 5:** Commit `Etappe 0: Secret-Prüfung und Prüfung für Pull Requests`.

---

## Etappe 1: Einträge, Uhr, Zusammenführen (ohne Netzwerk)

### Task 1.1: Hybride logische Uhr

**Files:** Create: `src/sync/hlc.ts`, `src/sync/hlc.test.ts`

**Interfaces – Produces:**
```ts
export type Hlc = string; // "<ms 13 Stellen>:<zähler 4 Stellen>:<geraet>", lexikografisch = zeitlich vergleichbar
export interface HlcZustand { ms: number; zaehler: number; geraet: string }
export function neueGeraeteId(): string;                       // 8 Zeichen [a-z0-9]
export function tick(z: HlcZustand, jetzt: number): { z: HlcZustand; hlc: Hlc };
export function empfange(z: HlcZustand, fremd: Hlc | number, jetzt: number): HlcZustand; // number = Serverzeit in ms
export function vergleiche(a: Hlc, b: Hlc): -1 | 0 | 1;
export function hlcMs(h: Hlc): number;
export function istHlc(s: unknown): s is Hlc;                   // /^\d{13}:\d{4}:[a-z0-9]{8}$/
```

- [ ] **Step 1: Tests:** `tick` erzeugt streng steigende Werte, auch bei gleichem `jetzt` (Zähler steigt) und wenn die Uhr zurückspringt (`jetzt` kleiner als der letzte Wert). `empfange` mit einem fremden, späteren Wert führt dazu, dass der nächste `tick` größer ist als dieser Wert. `vergleiche` stimmt mit dem Zeichenkettenvergleich überein. Zählerüberlauf über 9999 erhöht `ms` um 1. `istHlc` lehnt `"1:1:x"` ab.
- [ ] **Step 2:** Tests scheitern lassen, umsetzen, Tests bestehen lassen.
- [ ] **Step 3:** Commit `Sync: hybride logische Uhr`.

### Task 1.2: Plan in Einträge zerlegen und wieder zusammensetzen

**Files:** Create: `src/sync/eintraege.ts`, `src/sync/eintragSchemas.ts`, `src/sync/eintraege.test.ts`. Modify: `src/lib/types.ts` (`Feiertag.id?: string`), `src/lib/schema.ts` (`feiertagSchema` mit `id: id.optional()`; die Teilschemas `personSchema`, `varianteSchema`, `blockSchema`, `ferienSchema`, `besondererTagSchema`, `feiertagSchema` und `planFelder` exportieren), `src/speicher/arbeitsbereich.ts` (`erzeugeBackup` entfernt `id` aus `feiertage`, damit ältere App-Stände Exporte weiter lesen).

**Interfaces – Produces:**
```ts
export type EintragTyp = 'plan' | 'person' | 'variante' | 'block' | 'besonderer_tag' | 'ferien' | 'feiertag';
export interface Eintrag { plan_id: string; typ: EintragTyp; id: string; daten: Record<string, unknown>;
  zeiten: Record<string, Hlc>; geloescht: Hlc | null }
/** Feldänderung ohne Zeitstempel (aus diffPlan); Zeitstempel vergibt der Aufrufer per tick */
export interface Aenderung { plan_id: string; typ: EintragTyp; id: string; felder: Record<string, unknown>; loeschen?: true }
export const FELDER: Record<EintragTyp, readonly string[]>;
export function eintragsSchluessel(e: Pick<Eintrag, 'plan_id' | 'typ' | 'id'>): string; // "plan_id|typ|id"
export function zerlegePlan(plan: Plan, neueId: () => string): Aenderung[];   // alle Felder, für neue Pläne/Übernahme
export function diffPlan(alt: Plan, neu: Plan, neueId: () => string): Aenderung[];
export interface ZusammensetzErgebnis { plaene: Plan[]; hinweise: string[] }
export function setzePlaeneZusammen(eintraege: Eintrag[], ansicht: Record<string, { aktiveVariante?: string }>): ZusammensetzErgebnis;
```

Feste Werte aus Spec 6.2:
- `FELDER.plan` = name, bundesland, regionaleFeiertage, planungsjahr, farbeGemeinsam, variantenAktiv
- `person` = name, farbe, anspruch, resturlaub, arbeitstage, heiligabend, silvester (id = `p1`/`p2`)
- `variante` = name, beschreibung, startetLeer, pos
- `block` = name, variante, wer, von, bis, notiz, status_p1, status_p2, pos (`status_pX` = `Status | null`)
- `besonderer_tag` = datum, name, jaehrlich, symbol, pos
- `ferien` = name, von, bis, pos
- `feiertag` = datum, name, pos
- `pos` wird nur beim Anlegen gesetzt (Index zu diesem Zeitpunkt). Sortiert wird nach `pos`, danach nach `id`. Einträge in Listen ohne `id` (Feiertage aus `feiertageFuer`, neu angelegte Feiertage) bekommen in `diffPlan`/`zerlegePlan` eine ID über `neueId`.
- `aktiveVariante`, `revision` und `geaendertAm` werden **nicht** zerlegt.
- Beim Zusammensetzen: Ein Plan erscheint nur, wenn `plan`, die Person `p1` und mindestens eine Variante aktiv sind. Sonst gibt es den Hinweis „Plan „…“ ist noch unvollständig“. Einträge, deren Schema-Prüfung scheitert, werden weggelassen, mit dem Hinweis „N Einträge in „…“ sind ungültig und werden nicht angezeigt“. Hängende Verweise werden repariert: Ein Block mit unbekannter Variante bekommt `variante = AUS`, ein Block mit fehlender Person bekommt `wer = 'alle'`, und der Status einer fehlenden Person entfällt. `aktiveVariante` kommt aus `ansicht`, sonst ist es die erste Variante. Unbekannte Felder in `daten` werden ignoriert (sie bleiben im Eintrag gespeichert). Das Ergebnis muss `planSchema` bestehen.

- [ ] **Step 1: Tests:**
  - `rundreise ohne verlust`: `setzePlaeneZusammen(zuEintraegen(zerlegePlan(testplan)))` ist gleich `testplan`, abgesehen von Feiertags-IDs und `aktiveVariante` (Hilfsfunktion `zuEintraegen` im Test, Zeitstempel beliebig). Grundlage ist `src/test/testplan.ts`.
  - `diff erkennt genau ein Feld`: Die Notiz eines Blocks ändern → genau `[{typ:'block', id, felder:{notiz}}]`.
  - `diff statuswechsel`: `setzeBlockStatus(p,'b1','p2','Beantragt')` → `felder:{status_p2:'Beantragt'}`.
  - `diff loeschen`: `entferneBlock` → `{typ:'block', id, loeschen:true}`.
  - `diff neuer feiertag ohne id` → ein `feiertag` mit neuer ID und allen Feldern.
  - `diff unveraendert` → `[]`.
  - `haengende variante wird geparkt` (Review Focus 2).
  - `unvollstaendiger plan wird versteckt`.
  - `ungueltiger eintrag wird weggelassen, plan bleibt`.
  - `export ohne feiertags-ids`: Das Ergebnis von `erzeugeBackup` enthält kein `feiertage[].id`.
  - Die bestehenden Tests in `schema.test.ts` bleiben grün.
- [ ] **Step 2:** Tests scheitern lassen, umsetzen, Tests bestehen lassen. Volle Suite grün.
- [ ] **Step 3:** Commit `Sync: Plan in Einträge zerlegen und zusammensetzen`.

### Task 1.3: Regel fürs Zusammenführen und gemeinsame Testfälle

**Files:** Create: `src/sync/zusammenfuehren.ts`, `src/sync/zusammenfuehren-faelle.json`, `src/sync/zusammenfuehren.test.ts`

**Interfaces – Produces:**
```ts
/** Eingehende Änderung mit Zeitstempeln (so geht sie auch an den Server) */
export interface Schreibung { gruppe_id: string; plan_id: string; typ: EintragTyp; id: string;
  daten: Record<string, unknown>; zeiten: Record<string, Hlc>; geloescht: Hlc | null }
export function fuehreZusammen(vorher: Eintrag | undefined, s: Schreibung): Eintrag;
```
Regel: Für jedes Feld `f` in `s.zeiten` wird übernommen, wenn `vorher.zeiten[f]` fehlt oder `s.zeiten[f] > vorher.zeiten[f]` (Zeichenkettenvergleich). `geloescht` = das größere der beiden, wobei `null` als kleinster Wert gilt. **Gelöschtes bleibt gelöscht**: Spätere Feldänderungen werden noch eingetragen, der Eintrag bleibt aber markiert. Felder, die `s` nicht kennt, bleiben unverändert.

- [ ] **Step 1:** `zusammenfuehren-faelle.json` mit mindestens 10 Fällen `{name, vorher, schreibung, nachher}` anlegen: neu, späteres Feld gewinnt, früheres verliert, verschiedene Felder werden beide übernommen, gleicher Zeitstempel ändert nichts, Löschung gewinnt, Bearbeitung nach Löschung bleibt gelöscht, Löschung mit früherem Zeitstempel als die letzte Feldänderung bleibt gelöscht, unbekanntes Feld bleibt erhalten, Reihenfolge egal (A dann B = B dann A).
- [ ] **Step 2: Tests:** Jeder Fall aus der JSON-Datei. Dazu eine Eigenschaftsprüfung mit 200 zufälligen Folgen aus 2 Geräten: Jede Reihenfolge der Anwendung ergibt denselben Endzustand, und ein zweites Anwenden derselben Schreibung ändert nichts. Der Zufall kommt aus einem festen Seed, ohne neue Abhängigkeit.
- [ ] **Step 3:** Tests scheitern lassen, umsetzen, Tests bestehen lassen.
- [ ] **Step 4:** Commit `Sync: Felder zusammenführen, gemeinsame Testfälle`. **Etappe 1 abgeschlossen:** E2E (Gast) grün, `docs/fortschritt.md` fortschreiben.

---

## Etappe 2: Datenbank und Zugriffsregeln

### Task 2.1: Probe: RLS in PGlite (Wegwerf-Code)

**Files:** nur Scratchpad, außerdem `package.json` (Entwicklungsabhängigkeit `@electric-sql/pglite`).

- [ ] **Step 1:** `npm i -D @electric-sql/pglite`. Im Scratchpad ein Skript: Rollen `anon` und `authenticated` anlegen, dazu ein Schema `auth` mit `auth.uid()` (liest `current_setting('request.jwt.claim.sub', true)::uuid`). Eine Tabelle mit RLS und SELECT-Regel, eine security-definer-Funktion. Nach `SET ROLE authenticated` und `set_config('request.jwt.claim.sub', …)` muss gelten: fremde Zeilen sind unsichtbar, ein direktes INSERT scheitert, die Funktion schreibt.
- [ ] **Step 2: Ergebnis festhalten** in `docs/fortschritt.md`. **Klappt es**, laufen die SQL-Tests in 2.2 mit PGlite. **Klappt es nicht**, wird anstelle von 2.2 Step 3 eine Testdatei `supabase/tests/rls.remote.test.ts` geschrieben, die gegen die Testgruppe im echten Projekt läuft (nur mit `.env.local`, ohne sie übersprungen). In diesem Fall wird der Nutzer **vor** dem Weiterarbeiten informiert.

### Task 2.2: Migration mit Tabellen, RLS und Funktionen

**Files:** Create: `supabase/migrations/0001_grundlage.sql`, `supabase/tests/pglite-geruest.ts`, `supabase/tests/rls.test.ts`, `supabase/tests/sync_schreiben.test.ts`, `supabase/einrichtung.sql`. Modify: `vite.config.ts` (test.include um `supabase/**/*.test.ts` ergänzen), `tsconfig.json` (include `supabase/tests`), Lint-Skript (um `supabase/tests` ergänzen).

**Interfaces – Produces (SQL):**
- `gruppen(id uuid pk default gen_random_uuid(), name text not null, erstellt_am timestamptz default now())`
- `mitglieder(gruppe_id uuid references gruppen on delete cascade, user_id uuid references auth.users on delete cascade, email text not null, rolle text not null default 'mitglied', pk(gruppe_id, user_id))`
- `eintraege` wie in Spec 6.2, dazu `seq bigint not null` und der Index `(gruppe_id, seq)`. `check (typ in (…))` und `check (octet_length(daten::text) + octet_length(zeiten::text) <= 16384)`.
- `ist_mitglied(g uuid) returns boolean` security definer, `set search_path = ''`.
- `meine_gruppe() returns table(gruppe_id uuid, name text, mitglieder jsonb)` (Mitglieder ohne E-Mail der anderen Person, nur `user_id` und Anzeige `email` der eigenen Gruppe). Liefert 0 oder 1 Zeile.
- `sync_schreiben(aenderungen jsonb) returns jsonb` security definer, nur `authenticated`. Pro Element: Prüfungen (Mitglied, `typ`, `istHlc` als Regex `^\d{13}:\d{4}:[a-z0-9]{8}$`, nicht mehr als 86 400 000 ms in der Zukunft, Größe), dann `pg_advisory_xact_lock(hashtext(gruppe_id::text))`, dann Zusammenführen nach der Regel aus 1.3, dann `seq = nextval('eintraege_seq')`, `geaendert_von = auth.uid()`. Höchstens 500 Elemente, sonst Fehler. Rückgabe: `{"serverzeit": <ms>, "abgelehnt": [{"index": n, "grund": "…"}], "seq_max": n}`.
- `ping() returns bigint` (Serverzeit in ms), erlaubt für `anon` und `authenticated`.
- `konto_loeschen() returns void` security definer (meine Entscheidung abweichend von Spec 6.8: SQL-Funktion statt Edge Function, kein `service_role`-Schlüssel nötig). Sie entfernt die eigene Mitgliedschaft. Ist die Gruppe danach leer, löscht sie Gruppe und Einträge. Zum Schluss `delete from auth.users where id = auth.uid()`.
- `testgruppe_leeren() returns void`: Nur wenn die eigene Gruppe `name = '__test__'` heißt, werden deren Einträge gelöscht. Sonst Fehler.
- RLS: aktiv auf allen drei Tabellen. SELECT-Regeln für `authenticated` über `ist_mitglied`, keine INSERT/UPDATE/DELETE-Regeln. `revoke all … from anon`. Rolle `backup_leser` (LOGIN, Kennwort wird **nicht** in der Migration gesetzt) mit `grant select` und Regeln `TO backup_leser USING (true)` auf den drei Tabellen.
- `alter publication supabase_realtime add table eintraege`, im PGlite-Gerüst wird dafür eine leere Publication angelegt.
- `einrichtung.sql`: legt die Gruppe `'Wir'` und `'__test__'` an und trägt über `auth.users` die Mitglieder per E-Mail-Platzhalter `<EMAIL_1>` … ein. Enthält einen Kommentar, wie es im Dashboard ausgeführt wird.

- [ ] **Step 1:** `pglite-geruest.ts` schreiben: `async function neueDb(): Promise<{ db: PGlite; als(user: string | null, fn) }>`. Die Funktion legt das Gerüst für Supabase an (Rollen, `auth.users`, `auth.uid()`, Publication) und lädt `0001_grundlage.sql` unverändert.
- [ ] **Step 2: Tests `rls.test.ts`:** `anon` sieht 0 Zeilen in allen Tabellen und kann `sync_schreiben` nicht aufrufen. Ein Nutzer ohne Gruppe sieht 0 Zeilen. Ein Mitglied der Gruppe A sieht keine Zeilen der Gruppe B. Direktes INSERT, UPDATE oder DELETE auf `eintraege`, `mitglieder` und `gruppen` scheitert für `authenticated`. `sync_schreiben` mit einer fremden `gruppe_id` → Zeile `abgelehnt`, nichts geschrieben. `testgruppe_leeren` in der Gruppe `Wir` → Fehler. `konto_loeschen` des letzten Mitglieds löscht Gruppe und Einträge, beim vorletzten Mitglied bleiben sie stehen.
- [ ] **Step 3: Tests `sync_schreiben.test.ts`:** Alle Fälle aus `src/sync/zusammenfuehren-faelle.json` laufen über `sync_schreiben` und liefern dieselben `daten`, `zeiten` und `geloescht` wie in TypeScript. `seq` steigt. 501 Elemente → Fehler. Ein Zeitstempel 25 h in der Zukunft → abgelehnt mit Grund, die anderen Elemente desselben Aufrufs werden geschrieben. `geaendert_von` = Aufrufer.
- [ ] **Step 4:** Tests scheitern lassen, Migration schreiben, Tests bestehen lassen. Volle Suite und Lint grün.
- [ ] **Step 5:** Commit `Datenbank: Tabellen, Zugriffsregeln und Sync-Funktion`.

### Task 2.3: Supabase-Projekt einrichten (Nutzer) und Kurztest

**Files:** Create: `docs/supabase-einrichtung.md`, `scripts/supabase-kurztest.mjs`, `.env.example` (nur Variablennamen mit leeren Werten).

- [ ] **Step 1:** `docs/supabase-einrichtung.md` schreiben, nummeriert und für Laien verständlich:
  1. eigene Organisation und Projekt `urlaubsplaner`, Region **Frankfurt (eu-central-1)**, Datenbank-Kennwort im Passwortmanager
  2. *Authentication → Sign In / Providers*: „Allow new users to sign up“ **aus**, E-Mail-Provider an, „Confirm email“ aus, Mindestlänge des Kennworts 12
  3. *SQL Editor*: `0001_grundlage.sql` ausführen
  4. Konten mit *Add user* und **Auto Confirm** anlegen: das eigene, das der Partnerin und `test1`/`test2` (Testadressen)
  5. `einrichtung.sql` mit den echten Adressen **nur im Dashboard** ausfüllen und ausführen, nichts davon speichern
  6. Kennwort für `backup_leser` setzen (`alter role … password`), im Passwortmanager ablegen
  7. URL und publishable key in `.env.local` eintragen (`VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY`), dazu `SYNC_TEST1_EMAIL`, `SYNC_TEST1_PASSWORT`, `SYNC_TEST2_…`
- [ ] **Step 2: ANHALTEN.** Den Nutzer bitten, die Schritte 1–7 auszuführen, und warten.
- [ ] **Step 3:** `scripts/supabase-kurztest.mjs` (Node, `@supabase/supabase-js` als Laufzeitabhängigkeit jetzt installieren) prüft gegen das echte Projekt:
  - (a) `ping` antwortet
  - (b) ohne Login liefert `eintraege` 0 Zeilen, und `sync_schreiben` scheitert
  - (c) `signUp` mit einer Zufallsadresse scheitert
  - (d) `test1` kann sich mit Kennwort anmelden, `meine_gruppe` liefert `__test__`
  - (e) `test1` schreibt per `sync_schreiben` einen Eintrag, `test2` sieht ihn, ein direktes `insert` scheitert
  - (f) `testgruppe_leeren` leert die Gruppe
  
  Ausgabe: je Zeile `OK`/`FEHLER`, Exit 1 bei einem Fehler. Ohne `.env.local` endet das Skript mit einem Hinweis und Exit 2.
- [ ] **Step 4:** Ausführen, alle Prüfungen `OK`. Ergebnis (ohne Adressen) in `docs/fortschritt.md` festhalten.
- [ ] **Step 5: Früher Ping gegen das Pausieren (Spec 6.9):** Mit OK des Nutzers wird das private Repo `urlaubsplaner-backup` angelegt (siehe 7.1 Step 1, zunächst **nur** Repo und die Secrets `SUPABASE_URL` und `SUPABASE_KEY`). Es bekommt einen Workflow `ping.yml` (Cron `11 4 * * *`, `curl -fsS -X POST "$SUPABASE_URL/rest/v1/rpc/ping" -H "apikey: $SUPABASE_KEY" -H "Content-Type: application/json" -d '{}'`). Das Startdatum kommt in `docs/fortschritt.md`, die Prüfung steht nach 8 Tagen an.
- [ ] **Step 6:** Commit `Supabase: Einrichtungsanleitung und Kurztest`. **Etappe 2 abgeschlossen.**

---

## Etappe 3: Sync auf dem Gerät

### Task 3.1: Lokale Sync-Datenbank

**Files:** Create: `src/sync/lokaleDb.ts`, `src/sync/lokaleDb.test.ts` (mit `fake-indexeddb`)

**Interfaces – Produces:**
```ts
export interface AusgangsEintrag { nr?: number; schreibung: Schreibung; abgelehnt?: string }
export interface SyncMeta { geraet: string; hlc: HlcZustand; merkpunkt: number; gruppeId: string | null;
  aktiverPlanId: string | null; ansicht: Record<string, { aktiveVariante?: string }>; letzterAbgleich: string | null }
export class LokaleSyncDb {
  static oeffne(userId: string): Promise<LokaleSyncDb>;           // DB "urlaubsplaner-sync-<userId>"
  alleEintraege(): Promise<Eintrag[]>;
  /** fuehreZusammen für jede Schreibung + optional in den Ausgang, alles in EINER Transaktion */
  wendeAn(s: Schreibung[], inAusgang: boolean): Promise<void>;
  ausgang(): Promise<AusgangsEintrag[]>;
  entferneAusAusgang(nrs: number[]): Promise<void>;
  markiereAbgelehnt(nr: number, grund: string): Promise<void>;
  meta(): Promise<SyncMeta>;
  setzeMeta(patch: Partial<SyncMeta>): Promise<void>;
  schliesse(): void;
  static loesche(userId: string): Promise<void>;
}
```

- [ ] **Step 1: Tests:** `wendeAn` ist atomar. Ein simulierter Fehler mitten in der Transaktion lässt weder Einträge noch Ausgang verändert zurück. `ausgang ueberlebt neues Oeffnen` (Review Focus 3). `meta` liefert beim ersten Mal eine neue Geräte-ID und `merkpunkt 0`. `loesche` entfernt die DB. Zwei `userId`s sind voneinander getrennt.
- [ ] **Step 2:** Tests scheitern lassen, umsetzen (natives IndexedDB, Stores `eintraege` mit Schlüssel `eintragsSchluessel`, `ausgang` mit autoIncrement, `meta`), Tests bestehen lassen.
- [ ] **Step 3:** Commit `Sync: lokale Datenbank`.

### Task 3.2: Sync-Motor mit Testserver im Arbeitsspeicher

**Files:** Create: `src/sync/transport.ts`, `src/sync/syncMotor.ts`, `src/sync/syncMotor.test.ts`

**Interfaces – Produces:**
```ts
export interface SchreibAntwort { serverzeit: number; abgelehnt: { index: number; grund: string }[]; seq_max: number }
export interface SyncTransport {
  schreibe(s: Schreibung[]): Promise<SchreibAntwort>;
  hole(gruppeId: string, nachSeq: number, limit: number): Promise<(Eintrag & { seq: number })[]>;
  beiAenderung(gruppeId: string, fn: () => void): () => void;  // Realtime; Rückgabe = abmelden
}
export class SpeicherServer { transportFuer(userId: string, gruppen: string[]): SyncTransport; offline: Set<string> }
export type SyncZustand =
  | { art: 'synchron'; letzter: string } | { art: 'laeuft' }
  | { art: 'offline'; wartend: number } | { art: 'fehler'; grund: 'anmeldung' | 'abgelehnt' | 'uhr' | 'server'; text: string; wartend: number };
export class SyncMotor {
  constructor(o: { db: LokaleSyncDb; transport: SyncTransport; gruppeId: string; jetzt?: () => number });
  start(): void; stop(): void;
  /** Aus der Oberfläche: Plan vorher/nachher → diffPlan → tick → db.wendeAn(…, true) → anstossen */
  aendere(alt: Plan | null, neu: Plan): Promise<void>;
  loescheEintraegeVonPlan(planId: string): Promise<void>;      // markiert typ 'plan' als gelöscht
  anstossen(): void;                                           // 300 ms Verzögerung, gebündelt
  synchronisiereJetzt(): Promise<void>;
  beiZustand(fn: (z: SyncZustand) => void): () => void;
  beiDaten(fn: () => void): () => void;                        // nach Änderungen in lokalen Einträgen
}
```
Ablauf von `synchronisiereJetzt`:
1. Sperre `navigator.locks.request('urlaubsplaner-sync-<gruppe>')`, wenn vorhanden.
2. Senden in Paketen zu 500. `empfange(serverzeit)`. Abgelehnte markieren. Wurde wegen der Uhr abgelehnt, einmal mit neuem `tick` erneut versuchen, sonst `fehler/uhr`.
3. Abrufen in Schleifen zu 1000 ab `merkpunkt`, dann `wendeAn(…, false)` und den Merkpunkt setzen.
4. Zustand setzen.

**Prüfung vor dem Senden (Spec 6.3):** `aendere` prüft jeden geänderten Eintrag (zusammengeführter Stand) mit seinem Schema aus `eintragSchemas.ts`. Ungültige Einträge werden lokal angewendet, kommen aber mit `abgelehnt: 'ungültig: <Feldtext>'` in den Ausgang und werden **nicht** gesendet. Zustand `fehler/abgelehnt`. Eine spätere gültige Änderung desselben Eintrags ersetzt die Sperre. Test: `ungueltiger wert wird nicht verteilt`.

Auslöser: `start` (sofort), `online`, `visibilitychange` (sichtbar), `beiAenderung`, ein Takt von 60 s, solange die Seite sichtbar ist. Nach einem Fehler neuer Versuch mit wachsender Wartezeit (2 s, 4 s … bis höchstens 60 s). Warnung bei Uhrabweichung: `|serverzeit − jetzt| > 5 min` → Zustand `fehler/uhr`, der Sync läuft trotzdem weiter. Nach jedem Abgleich `BroadcastChannel('urlaubsplaner-sync')` mit `{art:'daten'}`, andere Tabs rufen dann `beiDaten` auf.

- [ ] **Step 1: Tests** mit `SpeicherServer` (gleiche Regel `fuehreZusammen`, `seq`, Prüfung der Gruppe), zwei Motoren, zwei DBs (`fake-indexeddb`) und künstlicher Zeit:
  - A ändert, B synchronisiert → B sieht die Änderung
  - `zwei Geraete, verschiedene Felder` (Review Focus 1)
  - gleiches Feld → der spätere gewinnt auf beiden Geräten
  - B ist offline (`server.offline.add('B')`), ändert und löscht, A ändert. B online → beide Endzustände sind gleich, und B hatte `offline/wartend>0`
  - abgelehnte Zeile → Zustand `fehler/abgelehnt`, die anderen werden gesendet
  - Uhr von B 2 h vor → nach dem Abgleich sind die neuen Zeitstempel von B ≤ Serverzeit + Drift, Warnzustand
  - 1200 Änderungen → drei Sendepakete
  - `stop` beendet Takt und Realtime-Abo
- [ ] **Step 2:** Tests scheitern lassen, umsetzen, Tests bestehen lassen.
- [ ] **Step 3:** Commit `Sync: Abgleich-Motor`.

### Task 3.3: Transport über Supabase

**Files:** Create: `src/konto/supabase.ts`, `src/sync/supabaseTransport.ts`, `src/sync/supabaseTransport.remote.test.ts`. Modify: `src/vite-env.d.ts` (Typen für `VITE_SUPABASE_URL` und `VITE_SUPABASE_KEY`).

**Interfaces – Produces:**
```ts
// src/konto/supabase.ts
export const SYNC_VERFUEGBAR: boolean;  // beide Variablen gesetzt
export function holeSupabase(): Promise<SupabaseClient>; // einmalig per dynamic import, persistSession, autoRefreshToken
// src/sync/supabaseTransport.ts
export function supabaseTransport(sb: SupabaseClient): SyncTransport;
```
`schreibe` → `sb.rpc('sync_schreiben', { aenderungen })`. `hole` → `from('eintraege').select('plan_id,typ,id,daten,zeiten,geloescht,seq').eq('gruppe_id',…).gt('seq',…).order('seq').limit(…)`. `beiAenderung` → Kanal `postgres_changes` auf `eintraege` mit Filter `gruppe_id=eq.<id>`. Bei `onAuthStateChange('TOKEN_REFRESHED')` wird `sb.realtime.setAuth(token)` aufgerufen. Fehler werden auf `SyncZustand.grund` abgebildet: 401/JWT → `anmeldung`, Netzwerk → offline, sonst `server`.

- [ ] **Step 1:** `supabaseTransport.remote.test.ts` (wird ohne `.env.local` per `describe.skipIf` übersprungen und läuft nicht in CI): Zwei Motoren mit `test1` und `test2` gegen die Gruppe `__test__` und echtem `LokaleSyncDb` auf `fake-indexeddb`. A ändert, B empfängt per Realtime innerhalb von 10 s. Am Ende `testgruppe_leeren`.
- [ ] **Step 2:** Umsetzen. Lokal mit `.env.local` grün, ohne übersprungen. `npm run build:pages` **ohne** Variablen: Das Haupt-Bundle enthält kein `supabase` (`grep -L` auf `dist/assets/index-*.js`).
- [ ] **Step 3:** Commit `Sync: Supabase-Anbindung`.

### Task 3.4: `useSyncPlan` und Umschalten in der App

**Files:** Create: `src/hooks/useSyncPlan.ts`, `src/hooks/useSyncPlan.test.ts`. Modify: `src/hooks/usePlan.ts` (`useBrowserPlan` und `useServerPlan` exportieren, `PlanZustand` um `sync?: SyncZustand` und `modus: 'browser' | 'server' | 'sync'` erweitern), `src/App.tsx` (Aufteilung: `App` wählt `<MitBrowser/>`, `<MitServer/>` oder `<MitSync konto/>`, jede ruft ihren Hook auf und rendert `<AppInhalt zustand />`).

**Interfaces – Consumes:** `SyncMotor`, `LokaleSyncDb`, `setzePlaeneZusammen`, `useKonto` (aus 4.1, bis dahin als Parameter `{ userId, gruppeId, sb }`). **Produces:** `useSyncPlan(o: { userId: string; gruppeId: string; transport: SyncTransport }): PlanZustand`.

Abbildung: `aendere(fn)` → neuer Plan → `motor.aendere(alt, neu)`, die Oberfläche wird sofort aktualisiert. `wechslePlan` und das Setzen von `aktiveVariante` werden nur in `meta` gespeichert (`aktiveVariante`-Änderungen erkennt der Hook im `aendere`-Ergebnis und nimmt sie aus dem Vergleich). `legePlanAn` und `duplizierePlan` → `zerlegePlan`. `loeschePlan` → `loescheEintraegeVonPlan`. Die Rückfrage in den Einstellungen lautet im Sync-Modus „Plan „…“ für alle Mitglieder löschen?“ (Modify `src/components/Einstellungen.tsx`, nur dieser Text, abhängig von `zustand.modus === 'sync'`). `importiere(…)` → **immer** `duplizierePlan` je Plan (neue IDs), `art` wird ignoriert. `letztesBackup` und `merkeBackup` in `meta`. `loescheAlles` → `LokaleSyncDb.loesche` und Abmelden (über einen Callback aus dem Konto). `status` wird aus `SyncZustand` abgeleitet (`gespeichert` = lokal geschrieben).

- [ ] **Step 1: Tests** (`useSyncPlan.test.ts` mit `@testing-library/react` falls vorhanden, sonst mit `react-dom/client` und `act` in jsdom, **ohne neue Abhängigkeit**. Ist kein DOM-Testumfeld vorhanden, wird die Logik als reine Funktion `syncPlanAktionen` getestet und der Hook nur dünn darumgelegt):
  - `aendere` aktualisiert sofort und legt genau eine Ausgangszeile an
  - der Wechsel der aktiven Variante erzeugt **keine** Ausgangszeile
  - `importiere` legt neue IDs an, auch wenn die ID schon vorhanden ist
  - `loeschePlan` blendet den Plan aus
- [ ] **Step 2:** Umsetzen. Die E2E-Tests für Gäste bleiben unverändert grün.
- [ ] **Step 3:** Commit `Sync: Pläne der Gruppe in der App`. **Etappe 3 abgeschlossen.**

---

## Etappe 4: Konto, Status, Datenschutz

### Task 4.1: Konto und Login

**Files:** Create: `src/konto/konto.ts`, `src/konto/konto.test.ts`, `src/components/Konto.tsx`. Modify: `src/hooks/useRoute.ts` (Route `konto`), `src/App.tsx` (Navigation: Desktop-Eintrag „Konto“ mit `nur: 'desktop'`, auf dem Handy unter *Mehr*, nur wenn `SYNC_VERFUEGBAR`), `src/components/Hilfe.tsx` (`MehrSeite`: Eintrag Konto).

**Interfaces – Produces:**
```ts
export type KontoZustand =
  | { art: 'aus' }                       // kein Supabase konfiguriert → kein Login
  | { art: 'gast' } | { art: 'laedt' }
  | { art: 'angemeldet'; userId: string; email: string; gruppe: { id: string; name: string } | null; startKennwort: boolean };
export function useKonto(): KontoZustand & {
  anmelden(email: string, kennwort: string): Promise<string | null>;  // null = ok, sonst Fehlertext
  abmelden(o?: { trotzWartender?: boolean }): Promise<'ok' | 'wartend'>;
  aendereKennwort(neu: string): Promise<string | null>;               // mind. 12 Zeichen
  loescheKonto(): Promise<string | null>;
};
```
Anmelden lädt `holeSupabase()`. Ohne Netz wird eine vorhandene Sitzung aus localStorage genutzt (Supabase lädt sie selbst). `startKennwort` = `user_metadata.kennwort_geaendert !== true`. Danach blendet die Konto-Seite die Aufforderung ein, das Kennwort zu ändern. Beim Abmelden mit wartendem Ausgang → `'wartend'`, die Oberfläche fragt dann „Erst synchronisieren“ / „Trotzdem abmelden (Änderungen gehen verloren)“. Danach `LokaleSyncDb.loesche(userId)` und `signOut()`. Fehlertexte: falsches Kennwort → „E-Mail oder Kennwort stimmt nicht.“, offline → „Für die Anmeldung brauchst du Internet.“

Konto-Seite: als Gast ein Kurztext (was „gemeinsam planen“ bedeutet, nur auf Einladung) mit Anmeldeformular (`autocomplete` `username`/`current-password`), dazu „Kennwort vergessen?“ → „Frag die Person, die dich eingeladen hat. Sie kann es zurücksetzen.“. Angemeldet: E-Mail, Gruppe, Kennwort ändern (`new-password`), Abmelden, Konto löschen (siehe 4.3), „Lokale Pläne übernehmen“ (aus 5.1). Ohne Gruppe: „Dein Konto ist noch keinem gemeinsamen Plan zugeordnet.“

- [ ] **Step 1: Tests** (Logik mit einem nachgebildeten `SupabaseClient`): Anmeldung ok/falsch/offline, `abmelden warnt bei offenem ausgang` (Review Focus 4), `trotzWartender` löscht die DB, ein Kennwort mit 11 Zeichen wird abgelehnt, ohne Gruppe ist `gruppe: null`.
- [ ] **Step 2:** Tests scheitern lassen, umsetzen, Tests bestehen lassen. `App` nutzt `useKonto`: `angemeldet && gruppe` → `MitSync`, sonst `MitBrowser`.
- [ ] **Step 3:** Commit `Konto: Anmelden, Kennwort, Abmelden`.

### Task 4.2: Sync-Status und Plan-Umschalter in der Kopfzeile

**Files:** Create: `src/components/SyncStatus.tsx`. Modify: `src/App.tsx` (Kopfzeile: Plannamen durch einen Umschalter ersetzen, wenn es mehr als einen Plan gibt, als `<select>` mit Beschriftung, mindestens 44 px; daneben `SyncStatus` im Sync-Modus), `src/styles.css`.

Texte (fest): „Synchron ✓“, „Wird synchronisiert …“, „Offline – {n} Änderung(en) warten“, „Nicht synchronisiert – Details“, „Server nicht erreichbar“. Die Detailansicht (Dialog) zeigt den letzten Abgleich (lokale Zeit), die Zahl der wartenden Änderungen, abgelehnte Einträge mit Grund, den Knopf „Jetzt synchronisieren“ und bei `server` den Satz „Antwortet der Server länger nicht, ist das Projekt vielleicht pausiert. Deine Änderungen bleiben auf diesem Gerät gespeichert.“

- [ ] **Step 1:** E2E-Layoutprüfung (in `e2e/layout.spec.ts`) ergänzen: Der Umschalter in der Kopfzeile ist bei 375 px sichtbar und erzeugt keinen horizontalen Überlauf (Gast mit 2 Plänen).
- [ ] **Step 2:** Umsetzen. Gast-E2E grün.
- [ ] **Step 3:** Commit `Oberfläche: Sync-Status und Plan-Umschalter in der Kopfzeile`.

### Task 4.3: Konto löschen

**Files:** Modify: `src/components/Konto.tsx`, `src/konto/konto.ts`

Ablauf: Knopf „Konto löschen“ → Dialog. Zuerst kommt das Angebot „Vorher Backup speichern“ (`exportiereBackup`). Dann muss man `LÖSCHEN` eintippen, danach `rpc('konto_loeschen')`, `LokaleSyncDb.loesche` und `signOut`. Text: „Deine gemeinsamen Pläne bleiben für die anderen Mitglieder erhalten. Bist du das letzte Mitglied, werden sie gelöscht.“

- [ ] **Step 1: Test** (nachgebildeter Client): ohne Eintippen kein Aufruf. Bei Erfolg werden die DB gelöscht und `signOut` aufgerufen. Bei einem Fehler wird der Fehlertext angezeigt, und es wird nichts lokal gelöscht.
- [ ] **Step 2:** Umsetzen, prüfen, Commit `Konto: Konto löschen`.

### Task 4.4: CSP, Datenschutz-Seite und kleine Punkte aus der Sichtprüfung

**Files:** Modify: `vite.config.ts` (CSP: Ist `VITE_SUPABASE_URL` beim Build gesetzt, wird `connect-src 'self' <url> <url mit wss://>` gesetzt, sonst unverändert; `CSP` wird zu `erzeugeCsp(supabaseUrl?: string): string`), `src/components/Datenschutz.tsx`, `src/App.tsx` (Backup-Banner nur im Gast-Modus und einzeilig), `src/styles.css` (Mindesthöhe der Knöpfe und Chips 44 px, `overflow-wrap: anywhere` für die Quellen, Kalendertage bleiben), bestehende CSP-Tests.

Datenschutz-Seite: zwei Abschnitte. **„Ohne Anmeldung“** mit dem bisherigen Text. **„Mit Anmeldung (gemeinsam planen)“**: gespeichert werden E-Mail-Adresse und Plandaten bei Supabase in Frankfurt (EU), tägliche verschlüsselte Backups in einem privaten Repository, keine Mails, kein Tracking, Konto löschen unter *Konto*. „Speicher-Status“ wird umbenannt in „Dauerhaft speichern (Browser)“ mit einem Satz Erklärung. „Alle Daten auf diesem Gerät löschen“ mit Login: „Löscht nur die Daten auf diesem Gerät und meldet dich ab. Gemeinsame Pläne bleiben erhalten.“

- [ ] **Step 1: Tests:** `erzeugeCsp()` ist gleich dem heutigen String. `erzeugeCsp('https://abc.supabase.co')` enthält genau `connect-src 'self' https://abc.supabase.co wss://abc.supabase.co`. Layout-E2E: `#/datenschutz` hat bei 375 px keinen Überlauf (scrollWidth ≤ 375). Kein Knopf in `#/uebersicht` ist niedriger als 44 px (Kalendertage ausgenommen).
- [ ] **Step 2:** Umsetzen, Tests bestehen lassen, Gast-E2E grün.
- [ ] **Step 3:** Commit `Datenschutz-Seite, CSP und Klickflächen`. **Etappe 4 abgeschlossen.**

---

## Etappe 5: Lokale Pläne übernehmen

### Task 5.1: Übernahme ohne doppelte Einträge

**Files:** Create: `src/sync/uebernahme.ts`, `src/sync/uebernahme.test.ts`, `src/components/Uebernahme.tsx`. Modify: `src/hooks/useSyncPlan.ts` (Aktion `uebernimm`), `src/components/Konto.tsx`, `src/App.tsx` (Dialog nach dem ersten Login, wenn lokale Pläne existieren und `meta.uebernahmeAngeboten` nicht gesetzt ist).

**Interfaces – Produces:**
```ts
export type Konfliktwahl = 'zusammenfuehren' | 'eigener' | 'ueberspringen';
export interface UebernahmeVorschau { planId: string; name: string; jahr: number;
  art: 'neu' | 'gleiche-id' | 'gleicher-name'; zielPlanId?: string }
export function vorschau(lokal: Plan[], gruppe: Plan[]): UebernahmeVorschau[];
export function uebernahmeAenderungen(lokal: Plan[], gruppe: Plan[], wahl: Record<string, Konfliktwahl>, neueId: () => string): Aenderung[];
```
Regeln aus Spec 6.6:
- `neu` und `gleiche-id` → `zerlegePlan` mit den vorhandenen IDs (bei gleicher ID gewinnt dank der Zeitstempel der neuere Stand in der Gruppe).
- `gleicher-name` (gleicher Name, gleiches Jahr, andere ID) richtet sich nach der Wahl:
  - `eigener` → `duplizierePlan`
  - `ueberspringen` → nichts
  - `zusammenfuehren` → nur die Blöcke, besonderen Tage und Ferien des lokalen Plans, die es im Zielplan noch nicht gibt (Block: gleiche `von`/`bis`/`wer`/`name`; besonderer Tag: gleiches `datum`/`name`; Ferien: gleiches `von`/`bis`), mit neuen IDs unter `zielPlanId`
- Doppelte Plan-IDs innerhalb von `lokal` → der zweite Plan bekommt per `duplizierePlan` eine neue ID.
- Die lokalen Daten bleiben unverändert.

- [ ] **Step 1: Tests:** `uebernahme ist idempotent` (Review Focus 5): Zweimal anwenden auf `SpeicherServer` ergibt dieselbe Zahl aktiver Einträge. Zwei Geräte übernehmen dasselbe Backup → keine doppelten Einträge. Bei `gleicher-name` mit `zusammenfuehren` kommen nur fehlende Blöcke dazu. Doppelte lokale IDs → zwei Pläne. `BrowserSpeicher` ist danach unverändert.
- [ ] **Step 2:** Tests scheitern lassen, umsetzen, Tests bestehen lassen. Der Dialog zeigt eine Liste mit Häkchen pro Plan. Bei `gleicher-name` steht eine Auswahl mit drei Optionen daneben (Standard „Zusammenführen“). Text: „Deine Pläne auf diesem Gerät bleiben zusätzlich erhalten.“
- [ ] **Step 3:** Commit `Sync: lokale Pläne übernehmen`. **Etappe 5 abgeschlossen.**

---

## Etappe 6: E2E mit zwei Nutzern

### Task 6.1: Playwright gegen das echte Projekt

**Files:** Create: `playwright.sync.config.ts`, `e2e-sync/hilfen.ts`, `e2e-sync/zwei-nutzer.spec.ts`. Modify: `package.json` (`test:e2e:sync`), Lint-Skript, `tsconfig.json`.

Aufbau: Der Build läuft mit den Variablen aus `.env.local` auf eigenem Port 4174 (`vite build --mode pages --outDir dist-sync`, Vorschau mit `--outDir`). `dist-sync/` kommt in `.gitignore`. Zwei `browser.newContext()`. `anmelden(page, nr)` nutzt `SYNC_TESTn_*`. `beforeEach` und `afterAll` rufen `testgruppe_leeren` über supabase-js auf. Ohne `.env.local` wird alles übersprungen.

- [ ] **Step 1: Tests:**
  1. A legt einen Plan per Startassistent an, B sieht ihn ohne Neuladen innerhalb von 15 s.
  2. A ändert die Notiz, B gleichzeitig den Status desselben Blocks → beide sehen beides.
  3. Beide ändern den Namen desselben Blocks, B als Zweiter → beide sehen den Namen von B.
  4. B `setOffline(true)`, ändert und löscht einen Block, Status „Offline – 2 Änderungen warten“. A ändert einen anderen Block. B `setOffline(false)` → beide gleich.
  5. B lädt offline neu → der Plan ist da (lokale DB plus Service Worker).
  6. Ein Gast-Plan aus dem Startassistenten wird nach dem Login per Übernahme-Dialog übernommen, ein zweites Mal übernehmen ändert nichts.
  7. Abmelden mit wartender Änderung zeigt die Warnung.
  8. Kontext C ohne Login: keine Pläne von A und B, der Startassistent erscheint.
  
  Alle Tests bei 1280 px, Test 1 und 4 zusätzlich bei 375 px (Handy-Projekt).
- [ ] **Step 2:** `npm run test:e2e:sync` grün, Gast-`npm run test:e2e` grün. Screenshots der Konto-Seite und des Sync-Status bei 375/1280, hell und dunkel, im Scratchpad ansehen und Auffälligkeiten beheben.
- [ ] **Step 3:** Commit `E2E: zwei Nutzer, gleichzeitig und offline`. **Etappe 6 abgeschlossen.**

---

## Etappe 7: Backups

### Task 7.1: Backup-Repository

**Files** (eigenes Repo, lokal unter `C:\VSClaude\urlaubsplaner-backup`, **nicht** im App-Repo): `README.md`, `.github/workflows/backup.yml`, `schluessel/empfaenger.txt` (öffentlicher age-Schlüssel), `skripte/aufraeumen.sh`, `skripte/pruefe-wiederherstellung.mjs`, `wiederherstellen.sql`, `.gitignore`. Im App-Repo: Abschnitt „Backups“ in der README (Verweis, keine Interna).

- [ ] **Step 1: ANHALTEN, Nutzer:** `age-keygen -o urlaubsplaner-backup.key` (Anleitung in der README des Backup-Repos), den privaten Schlüssel in den Passwortmanager und auf einen Ausdruck, **nicht** in einen Repo-Ordner. Die Zeile `# public key: age1…` geht an mich. Das private Repo `urlaubsplaner-backup` gibt es seit 2.3 Step 5 (sonst jetzt mit OK des Nutzers per `gh repo create --private` anlegen). Zusätzliche Secrets setzt der Nutzer: `DB_URL_BACKUP` (Session-Pooler, Nutzer `backup_leser.<ref>`), `SUPABASE_URL`, `SUPABASE_KEY`.
- [ ] **Step 2:** `backup.yml`: Cron `17 3 * * *` und `workflow_dispatch`, `permissions: contents: write`. Ablauf: `apt-get install postgresql-client-17` (oder die passende Version zum Server, aus `select version()`), `age` installieren, `ping` per REST (`curl …/rest/v1/rpc/ping` mit `apikey`), `pg_dump --data-only --table=public.gruppen --table=public.mitglieder --table=public.eintraege`, Zahl der Zeilen pro Tabelle in `backups/stand.json` (unverschlüsselt, nur Zahlen), `age -R schluessel/empfaenger.txt` → `backups/JJJJ/MM/urlaubsplaner-JJJJ-MM-TT.sql.age`, `skripte/aufraeumen.sh` (30 Tagessicherungen behalten, Monatserste immer), Commit als `github-actions[bot]`. Bei einem Fehler scheitert der Workflow, und GitHub schickt eine Mail.
- [ ] **Step 3:** Workflow mit `workflow_dispatch` auslösen (nach OK), Lauf grün, Datei vorhanden.
- [ ] **Step 4: Wiederherstellungstest** lokal: `age -d -i <schlüssel>`. Dann `pruefe-wiederherstellung.mjs`: lädt das PGlite-Gerüst (aus dem App-Repo per Pfadargument), `0001_grundlage.sql` und den Dump, vergleicht die Zeilenzahlen mit `stand.json` und gibt pro Gruppe die Zahl der Pläne und Blöcke aus. Erwartet: gleiche Zahlen. Datum, Befehle und Ergebnis (nur Zahlen) kommen in die README unter „Wiederherstellungstest“. Dazu eine Anleitung für den Ernstfall: neues Supabase-Projekt, Migration, `psql < dump`, Konten neu anlegen, `wiederherstellen.sql` (ordnet `mitglieder.user_id` über die `email` neu zu).
- [ ] **Step 5:** Commit im Backup-Repo, Push nach OK. Im App-Repo: README-Abschnitt, Commit `Doku: Backups`. **Etappe 7 abgeschlossen.** Ab hier wird die Pause-Prüfung beobachtet (Spec 6.9): Nach 8 Tagen ist das Projekt noch aktiv → Eintrag in `docs/fortschritt.md`.

---

## Etappe 8: Abschluss

### Task 8.1: Dokumentation, Gesamtreview, Freigabe

- [ ] **Step 1:** README des App-Repos: Abschnitte „Gemeinsam planen (Login)“, „Betriebsarten“ (Gast/Sync/Server), „Eigenes Supabase-Projekt einrichten“ (Verweis auf `docs/supabase-einrichtung.md`), „Backups“. Der Satz „Alle Daten bleiben auf dem eigenen Gerät“ wird auf den Gast-Modus eingeschränkt. `CLAUDE.md` und `docs/fortschritt.md` aktualisieren, die Liste „Später“ aus Spec 13 übernehmen und um neue Funde ergänzen.
- [ ] **Step 2:** Alle Prüfungen: typecheck, lint, test, Secret-Prüfung, `npm audit --audit-level=critical`, build:pages (mit und ohne Supabase-Variablen; ohne: CSP unverändert, kein Supabase im Bundle), test:e2e, test:e2e:sync, supabase-kurztest. `git log -p main..HEAD` auf echte Namen und Adressen prüfen (Suchbegriffe kommen vom Nutzer, nur lokal).
- [ ] **Step 3:** Gesamtreview des Branches mit `opus`. Funde beheben, danach ein erneutes Review.
- [ ] **Step 4: ANHALTEN.** Dem Nutzer berichten und um Freigabe bitten. Erst nach ausdrücklichem OK: Repository-Variablen `VITE_SUPABASE_URL` und `VITE_SUPABASE_KEY` setzen (Nutzer oder `gh variable set` nach OK), `deploy.yml` übergibt sie an `build:pages`, Push und Merge. Danach die Live-Seite prüfen: Gast ohne Login wie vorher, Login funktioniert, die CSP lässt nur Supabase zu.
