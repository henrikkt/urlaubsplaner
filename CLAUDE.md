# Urlaubsplaner

Deutsche PWA zum Planen von Urlaub (React 19, Vite, TypeScript, zod, Vitest, Playwright).
Das Repo ist **öffentlich**. Code, Kommentare und Oberflächentexte sind deutsch, im Ton „Sommer & Sonne“.

## Modi

- **Gast** (Standard): Pläne liegen nur im Browser (IndexedDB `urlaubsplaner`, `BrowserSpeicher`, `PLAN_SCHEMA = 3`). Bleibt unverändert.
- **Sync** (neu, Phase 1): Login mit E-Mail und Passwort, Abgleich über Supabase. Nur aktiv, wenn `VITE_SUPABASE_URL` gesetzt ist.
- **Server** (`VITE_STORAGE_MODE=server`): Express-Server in `server/`. Bleibt unverändert.

## Befehle

- `npm run dev:browser` – Entwicklung nur im Browser
- `npm run typecheck`, `npm run lint` (Oxlint), `npm test` (Vitest)
- `npm run test:remote` – Remote-Test gegen das echte Supabase-Projekt (Realtime, flaky, nicht Teil von `npm test`; liest `.env.local`)
- `npm run build:pages` – Build für GitHub Pages
- `npm run test:e2e` – Playwright mit Edge; vorher **immer** `npm run build:pages`, Port 4173 muss frei sein
- Vite lädt **keine** `.env`-Dateien (`envDir: false`): `build:pages` und Gast-E2E sind immer ohne Supabase.
  Mit Supabase: `npm run dev:sync`, `npm run build:sync` (nach `dist-sync/`), `npm run test:e2e:sync` (Port 4174),
  `npm run supabase:kurztest` – alle lesen `.env.local` ausdrücklich.

## Laufwerksbuchstabe (wichtig)

Vitest nur mit **großem** Laufwerksbuchstaben starten: Bash `cd /C/VSClaude/urlaubsplanung`,
PowerShell `Set-Location C:\VSClaude\urlaubsplanung`. Bei `c:\…` lädt Vitest doppelt, und alle Dateien
brechen mit `Cannot read properties of undefined (reading 'config')` ab.

## Regeln (Kurzfassung)

- Nur auf Branch `gemeinsamer-plan` im Hauptordner arbeiten. `.claude/worktrees/` (pausierter Audit-Worktree) ist **tabu**.
  Cherry-Picks *von* dort sind erlaubt, der Audit-Branch wird nie verändert.
- `data/` und `backup/` weder lesen noch ändern.
- Kein Push, Merge, Deploy und keine neuen Repos oder Supabase-Ressourcen ohne ausdrückliches OK des Nutzers.
- Nach jeder Aufgabe grün: `typecheck`, `lint`, `test`, `build:pages`. Vor jedem Etappen-Commit zusätzlich `test:e2e` (Gast-Modus).
- Keine echten Namen, E-Mail-Adressen, Plandaten oder Schlüssel im Repo. Testnamen sind erfunden („Alex“, „Sam“).
  In der Doku heißen die Mitglieder „Eigentümer“ und „Partnerin“.
- Im Build erlaubt: `VITE_SUPABASE_URL` und `VITE_SUPABASE_KEY` (publishable Key). `service_role` und `sb_secret_` dürfen nie in `src/` stehen.
- Ohne `VITE_SUPABASE_URL`: kein Login-Einstieg, CSP bleibt `connect-src 'self'`.
- Klickflächen mindestens 44 px.
- Commits enden mit `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Unter-Agenten mit `model: sonnet`, das Abschlussreview des Branches mit `opus`.
- Nach jeder Aufgabe `docs/fortschritt.md` fortschreiben.

## Verweise

- Spec: `docs/superpowers/specs/2026-12-02-gemeinsamer-plan-design.md`
- Plan: `docs/superpowers/plans/2026-12-02-gemeinsamer-plan.md`
- Fortschritt: `docs/fortschritt.md` (zuerst lesen, wenn man weitermacht)
