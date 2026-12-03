# Entwurf: Gemeinsamer Plan mit Login, Sync und Backup

Stand: 02.12.2026 · Branch `gemeinsamer-plan` (ab `main` 11fd52d) · Status: **Entwurf, wartet auf Freigabe**

## 1. Worum es geht

Der Urlaubsplaner ist heute eine statische PWA auf GitHub Pages. Jeder Browser hat seine eigenen Pläne in IndexedDB, und Daten lassen sich nur per Export und Import weitergeben. Die beiden Mitglieder (Eigentümer und Partnerin) wollen **dieselben Pläne gemeinsam bearbeiten**: auf mehreren Geräten, zur gleichen Zeit und auch offline, ohne sich gegenseitig Änderungen zu überschreiben. Für alle anderen, die die App heute nutzen (Familie, Freunde), soll sich nichts ändern. Das Vorhaben hat Vorrang vor allem anderen und soll am Anfang 0 € kosten.

## 2. Ziele, Nicht-Ziele, Anti-Ziele

**Ziele (Phase 1)**
- Login nur für eingeladene Konten (Eigentümer, Partnerin). Es gibt keine öffentliche Registrierung.
- Eine Gruppe mit zwei Mitgliedern besitzt **mehrere Pläne**, zum Beispiel 2027 und 2028. Beide sehen und bearbeiten alles darin: Personen, Blöcke, Varianten, besondere Tage, Ferien, Feiertage und Einstellungen.
- Offline-first: Die lokale Datenbank ist führend, der Sync läuft im Hintergrund, und sein Zustand ist sichtbar.
- Konflikte werden für jedes Feld einzeln gelöst. Gelöscht wird nur per Markierung, damit gleichzeitige Änderungen nicht verloren gehen.
- Nach dem Login kann man die bisherigen lokalen Pläne übernehmen, ohne doppelte Einträge.
- Ohne Login funktioniert die App weiter **genau wie heute**.
- ~~Tägliche, verschlüsselte Backups liegen in einem eigenen privaten Repo, und der Wiederherstellungstest ist dokumentiert.~~ Entfällt (Entscheidung des Eigentümers am 02.12.2026). Es bleibt nur der tägliche Ping gegen das Pausieren, gesichert wird über „Backup speichern“ in der App.
- Man kann das eigene Konto löschen. Daten liegen nur in der EU, im Repo stehen keine Secrets, die CSP bleibt streng, Dependabot läuft, und `npm audit` findet nichts Kritisches.

**Nicht-Ziele (Phase 1):** Konten für Vater und Freunde, ein Änderungsverlauf („wer hat was geändert“), Benachrichtigungen, Rechte innerhalb der Gruppe (beide dürfen alles), gemeinsames Bearbeiten von Fließtext Zeichen für Zeichen, eine Verknüpfung von Personen im Plan mit Konten, Änderungen am Server-Modus für das WLAN.

**Anti-Ziele (das wäre ein Fehlschlag, auch wenn es technisch läuft)**
- Eine Änderung verschwindet still, weil die andere Person gleichzeitig etwas anderes geändert hat.
- Lokale Pläne gehen beim Login, Logout oder bei der Übernahme verloren oder erscheinen doppelt.
- Die Live-App auf `main` funktioniert für bisherige Nutzer schlechter, oder ihre Daten verschwinden.
- Jemand außerhalb der Gruppe kann per API Plandaten lesen, sei es über einen eigenen Login oder den öffentlichen Schlüssel.
- Secrets oder echte Plandaten landen im öffentlichen Repo oder in dessen Git-Verlauf.

## 3. Rahmen

- Das App-Repo `henrikkt/urlaubsplaner` ist **öffentlich**. Der Git-Verlauf ist geprüft: Er enthält keine Plandaten und keine Namen, nur eine noreply-Adresse. `data/`, `backup/`, `*.local.*` und `.env*` sind von Git ausgeschlossen.
- Der Trainingstracker belegt schon einen der zwei Gratis-Plätze bei Supabase. Der Urlaubsplaner wird das **zweite und letzte Gratis-Projekt**, ein eigenes Testprojekt ist also nicht möglich. Es ist ein eigenständiges Projekt: eigene Organisation oder zumindest eigenes Projekt, eigene Schlüssel, nichts geteilt.
- Auf dem Entwicklungsrechner gibt es kein Docker und keine Supabase-Kommandozeile. Node 26, Edge und Playwright sind vorhanden.
- Die App ist eine React-19/Vite-PWA mit Hash-Routing. Die Oberfläche ändert einen unveränderlichen `Plan` über `aendere(fn: Plan => Plan)` (`src/hooks/usePlan.ts`).
- Die Audit-Überarbeitung (Worktree `audit-ueberarbeitung`, 5 von 27 Aufgaben) bleibt unangetastet. Siehe Abschnitt 11.
- Push, Merge und Deploy gibt es nur nach ausdrücklicher Freigabe durch den Eigentümer. Bis dahin bleibt `main` live und unverändert.

## 4. Entscheidungen des Nutzers (02.12.2026)

1. Backend: **Supabase, Region Frankfurt (eu-central-1)**.
2. Konfliktmodell: **feingranulare Einträge, bei Konflikten gewinnt die letzte Änderung (für jedes Feld einzeln), Löschen nur als Markierung.**
3. **Eine App mit optionalem Login.** Ohne Login bleibt alles wie heute. Die Gruppe kann **mehrere Pläne** haben. Der Server-Modus bleibt in Phase 1 unverändert.
4. Login per **E-Mail-Adresse und Kennwort**. Zuerst war der Code aus einer E-Mail entschieden. Nach dem Gegenlesen hat der Eigentümer umgestellt, weil der Mailversand ohne eigene Domain unzuverlässig wäre. Neue Konten legt nur der Eigentümer an, es werden keine Mails verschickt.
5. Der Audit-Branch kommt **nicht** zuerst nach `main`. Der neue Branch startet von `main`. Der Commit mit der Korrektur für `cross-spawn` (Audit-Aufgabe 1) wird übernommen.

## 5. Ansätze

### 5.1 Backend (entschieden: Supabase)

| | Supabase | Firebase (Firestore) | Cloudflare Workers + D1 |
|---|---|---|---|
| Kosten am Anfang | 0 € | 0 € (Spark) | 0 € |
| EU-Region | Frankfurt | Frankfurt / eur3 | EU-Datenstandort wählbar |
| Grenzen des Gratis-Tarifs | **pausiert nach 7 Tagen ohne Aktivität**, höchstens 2 aktive Projekte, 500 MB Datenbank, E-Mail-Versand stark begrenzt | pausiert nicht, Kontingente pro Tag | pausiert nicht |
| Backups gratis | keine, eigener Export nötig | keine geplanten Backups (nur mit Bezahltarif) | Zeitreise über 30 Tage |
| Nur auf Einladung | Registrierung abschaltbar, Einladung eingebaut | Registrierung nur über Umwege zu sperren, ersatzweise eine Liste erlaubter Konten in den Regeln | Login selbst bauen |
| Zugriffsregeln | Postgres-Regeln für jede Zeile, testbar | Security Rules, mit Emulator testbar | im eigenen Code |
| Offline | selbst bauen | eingebaut (lokaler Zwischenspeicher, letzte Änderung gewinnt) | selbst bauen |
| Daten mitnehmen | Standard-Postgres (`pg_dump`) | eigenes Format | SQLite |
| Aufwand | mittel | gering bis mittel, aber Bindung an das SDK, großes Paket, mehr Ausnahmen in der CSP | hoch |

**Warum Supabase:** Die Registrierung lässt sich echt sperren. Die Zugriffsregeln stehen dort, wo die Daten liegen, und sind automatisch testbar. Daten und Backups liegen im Standardformat Postgres. Die Offline-Fähigkeit muss man selbst bauen. Das ist hier sogar ein Vorteil, weil der lokale Modus für Gäste ohnehin eigener Code bleibt und beide Modi so dieselbe Grundlage nutzen. Gegen das Pausieren hilft der tägliche Backup-Job (siehe 6.9). Ob er das wirklich verhindert, prüfen wir in Phase 1. Wird das Projekt doch pausiert, verliert man keine Daten: Die App läuft lokal weiter, und das Projekt lässt sich mit einem Klick wieder starten.

### 5.2 Sync-Verfahren (entschieden: letzte Änderung gewinnt, für jedes Feld einzeln)

- **A. Ein großer Datensatz pro Plan** wie heute, gespeichert mit Revisionsnummer: Gleichzeitiges Arbeiten erzeugt dauernd Konflikte. Ausgeschlossen durch die Anforderung.
- **B. Ein Datensatz pro Eintrag, die letzte Änderung gewinnt, für jedes Feld einzeln, gelöscht wird per Markierung** (gewählt): Ein Block, eine Variante, ein besonderer Tag und so weiter sind je ein Datensatz. Jedes Feld trägt einen Zeitstempel aus einer hybriden logischen Uhr (HLC). Bei gleichzeitigen Änderungen am **selben Feld** gewinnt die spätere. Bei Änderungen an **verschiedenen Feldern** bleiben beide erhalten. Das ist einfach, gut zu testen und passt zu Kalendereinträgen.
- **C. CRDT-Bibliothek** (Yjs, Automerge): Sie führt sogar Text zusammen, der gleichzeitig getippt wird. Für Formularfelder ist das zu viel: ein großes Paket, ein schwer zu prüfendes Format auf dem Server, und die Zugriffsregeln wären nur noch pro Dokument möglich.
- **Fertige Sync-Dienste** (PowerSync, ElectricSQL, RxDB mit Supabase-Anbindung) scheiden aus. Sie bringen einen weiteren Dienstleister, der Daten verarbeitet, eigene Grenzen im Gratis-Tarif, oder sie lösen Konflikte nur für ganze Datensätze statt für einzelne Felder.

### 5.3 Speicherform auf dem Server (meine Entscheidung)

**Eine gemeinsame Tabelle `eintraege`** mit `typ` und den Daten als `jsonb`, eine Zeile pro Eintrag, statt einer eigenen Tabelle pro Art. Gründe: Es gibt nur eine Zusammenführungsfunktion, eine Regel und einen Abrufweg. Neue Felder brauchen keine Migration. Die Pläne sind klein, typischerweise unter 500 Einträgen. Die Prüfung der Felder übernimmt der Client mit den vorhandenen zod-Schemas. Der Server prüft `typ`, Größe und Gruppenzugehörigkeit. Der Nachteil ist, dass die Datenbank die Feldtypen nicht erzwingt. Das wird über die Prüfung beim Anwenden im Client abgefangen (6.4).

## 6. Entwurf

### 6.1 Betriebsarten

| | ohne Login (wie heute) | mit Login |
|---|---|---|
| Speicher | `BrowserSpeicher`: IndexedDB `urlaubsplaner`, unverändert | neue lokale Datenbank pro Konto, Sync mit Supabase |
| Pläne | lokale Pläne | Pläne der Gruppe |
| Export/Import, Drucken, ICS, CSV | ja | ja (ein Import landet in der Gruppe) |

- Die Anmeldung steht unter *Mehr → Konto / Gemeinsam planen*, auf dem Desktop in der Seitenleiste. Ein Gast sieht dort nur einen kurzen Hinweis und ein Anmeldefeld, sonst bleibt die Oberfläche gleich.
- Lokale Pläne bleiben auch nach dem Login **unverändert im Browser** liegen. Sie sind die Sicherung für den Fall, dass bei der Übernahme etwas schiefgeht. Nach dem Logout sieht man sie wieder.
- `usePlan()` wählt je nach Login den Speicher. Die Oberfläche (`aendere`, `plaene`, `wechslePlan` …) bleibt gleich, die Komponenten müssen also kaum angepasst werden.
- Der Server-Modus fürs WLAN (`VITE_STORAGE_MODE=server`) bleibt unverändert, dort gibt es keinen Login.
- **Import einer Backup-Datei mit Login:** Der Import fügt immer **als neue Pläne mit neuen IDs** hinzu. Er kann bestehende gemeinsame Pläne also nie still überschreiben. „Alles ersetzen“ gibt es mit Login nicht. Wer lokale Pläne ohne doppelte Einträge zusammenführen will, nutzt die Übernahme (6.6).
- **„Plan löschen“ mit Login** markiert den Plan für die ganze Gruppe als gelöscht, vorher kommt die Rückfrage „Auch für <Name> gelöscht“ (Name aus der Gruppe). **„Alle Daten auf diesem Gerät löschen“** löscht mit Login nur die lokalen Daten des Geräts (Gast-Pläne und Sync-Kopie) und meldet ab. In der Gruppe wird nichts gelöscht.

### 6.2 Datenmodell in Supabase

```
gruppen(id uuid pk, name text, erstellt_am)
mitglieder(gruppe_id → gruppen, user_id → auth.users, rolle text default 'mitglied', pk(gruppe_id,user_id))
eintraege(
  gruppe_id uuid → gruppen,
  plan_id   text,        -- ID des Plans (für typ='plan' gleich id)
  typ       text check in ('plan','person','variante','block','besonderer_tag','ferien','feiertag'),
  id        text,        -- ID des Eintrags, erzeugt vom Gerät
  daten     jsonb,       -- Felder des Eintrags
  zeiten    jsonb,       -- je Feld der HLC-Zeitstempel, z. B. {"name":"0000018f…-0003-geraetA"}
  geloescht text null,   -- HLC-Zeitstempel der Löschung (Markierung); null = aktiv
  geaendert_von uuid,    -- auth.uid() der letzten Schreibung (Grundlage für einen späteren Verlauf)
  seq       bigint,      -- aufsteigend je Gruppe, gesetzt vom Server, Merkpunkt beim Abrufen
  primary key (gruppe_id, plan_id, typ, id)
)
```

**Aufteilung des heutigen `Plan` in Einträge**
- `plan`: name, bundesland, regionaleFeiertage, planungsjahr, farbeGemeinsam, variantenAktiv
- `person` (id p1/p2): name, farbe, anspruch, resturlaub, arbeitstage, heiligabend, silvester
- `variante`: name, beschreibung, startetLeer, erstellt (für die Reihenfolge)
- `block`: name, variante, wer, von, bis, notiz, **status_p1, status_p2** (getrennt, damit beide gleichzeitig ihren Status setzen können)
- `besonderer_tag`, `ferien`: alle Felder
- `feiertag`: datum, name. **Feiertage bekommen eine feste ID** als **optionales** Feld `id` in `Feiertag`. Heute werden sie über ihre Position in der Liste angesprochen. **Das Planschema bleibt bei 3**, damit Gäste, ältere App-Stände im Service Worker und alte Exporte unberührt bleiben. Fehlende IDs vergibt erst die Sync-Schicht beim Zerlegen. Die Oberfläche der Einstellungen arbeitet danach mit der ID statt mit der Position. Vorher wird geprüft, ob das zod-Schema unbekannte Felder still entfernt oder ablehnt.
- **Nur auf dem Gerät** und nicht synchronisiert: `aktiveVariante` und der aktive Plan (Ansicht pro Person), `letztesBackup`, `revision` und `geaendertAm`.
- Felder mit Listen (arbeitstage, regionaleFeiertage) gelten als **ein** Wert, die letzte Änderung gewinnt.
- Löscht jemand einen Plan, wird nur der `plan`-Eintrag markiert. Seine übrigen Einträge bleiben liegen, werden nicht angezeigt und lassen sich für eine spätere Wiederherstellung nutzen.
- Wird eine Person entfernt, folgt das der heutigen Logik in `entfernePerson`. Betroffene Blöcke ändern sich als einzelne Feldänderungen.

**Zugriffsregeln (RLS)**
- Auf allen Tabellen ist RLS aktiv. Rollen `anon`: kein Zugriff. `authenticated`: nur Zeilen der eigenen Gruppen, über die Hilfsfunktion `ist_mitglied(gruppe_id)` (security definer, `search_path` fest gesetzt).
- **Genau eine Gruppe pro Konto** (Phase 1). Die App nimmt die einzige Gruppe aus `mitglieder`. Ein angemeldetes Konto ohne Gruppe sieht auf der Konto-Seite „Dein Konto ist noch keinem gemeinsamen Plan zugeordnet“ und arbeitet bis dahin lokal weiter.
- `gruppen` und `mitglieder` sind für Clients nur lesbar, und nur die eigenen. Angelegt werden sie per SQL-Skript im Supabase-Dashboard (`supabase/einrichtung.sql`, mit Platzhaltern für E-Mail-Adressen und ohne echte Daten im Repo).
- `eintraege` hat **nur eine SELECT-Regel** (`ist_mitglied`) und **keine Regel für INSERT, UPDATE oder DELETE**. Direktes Schreiben über die API ist damit ausgeschlossen. Geschrieben wird nur über `sync_schreiben(aenderungen jsonb)`, und zwar als **security definer** (`search_path` fest gesetzt, Aufruf nur für `authenticated` erlaubt). Die Funktion prüft für **jede** Zeile selbst `ist_mitglied(gruppe_id)` mit `auth.uid()` und setzt `geaendert_von` auf `auth.uid()`. Gelesen wird per SELECT unter RLS, mit dem Merkpunkt `seq > x`.
- Grenzen: höchstens 500 Änderungen pro Aufruf und 16 KB pro Zeile. Geprüft werden `typ` und das Format der Zeitstempel. **Einzelne ungültige Zeilen werden abgelehnt, nicht der ganze Aufruf.** Die Antwort nennt die abgelehnten Zeilen mit Grund, und der Client behält sie mit diesem Grund im Ausgang und zeigt sie im Sync-Status an.
- **Uhrzeit:** Die Antwort enthält die Serverzeit. Der Client bringt seine HLC damit auf mindestens diesen Stand und warnt im Sync-Status, wenn die Geräteuhr mehr als 5 Minuten abweicht. Zeitstempel, die mehr als 24 Stunden in der Zukunft liegen, werden abgelehnt (Schutz vor kaputten Uhren). Der Client erzeugt für solche Änderungen nach dem Abgleich mit der Serverzeit neue Zeitstempel und sendet sie erneut.
- **Realtime:** `eintraege` steht in der Publication `supabase_realtime`. Nach jeder Erneuerung des Tokens ruft der Client `realtime.setAuth` auf.
- **Gegen das Pausieren:** eine Funktion `ping()` (gibt nur `now()` zurück, für `anon` erlaubt) über die REST-API.

### 6.3 Lokale Datenbank und Plan-Ansicht

- Eine eigene IndexedDB pro Konto (`urlaubsplaner-sync-<userId>`) mit drei Bereichen: `eintraege` (Spiegel der Server-Zeilen samt Zeitstempeln), `ausgang` (noch nicht gesendete Feldänderungen) und `meta` (Merkpunkt, HLC-Zustand, Geräte-ID, aktiver Plan).
- **Plan-Ansicht:** Aus den aktiven Einträgen eines Plans wird das bekannte `Plan`-Objekt zusammengesetzt. Dabei wird geprüft, und ungültige Einträge werden aussortiert und gemeldet, statt den ganzen Plan zu verwerfen.
- **Schreiben:** `aendere(fn)` berechnet den neuen `Plan`. Ein Vergleich mit dem alten ergibt die geänderten Einträge und Felder. Diese bekommen einen HLC-Zeitstempel und werden lokal angewendet und in den `ausgang` gelegt, und zwar **in einer einzigen IndexedDB-Transaktion**. Danach wird der Sync angestoßen. Die Oberfläche merkt davon nichts.
- **Ungültige Werte** (vgl. Audit Nr. 1) dürfen nicht an die andere Person verteilt werden. Vor dem Senden werden Einträge mit dem zod-Schema ihres Typs geprüft. Ungültige Einträge bleiben lokal, und der Sync-Status zeigt das an.

### 6.4 Sync-Ablauf

1. **Senden:** Der `ausgang` geht gebündelt an `sync_schreiben`. Der Server führt jedes Feld zusammen: Der höhere Zeitstempel gewinnt, ist er gleich, die höhere Geräte-ID. Dann setzt er `seq`. Eine Markierung als gelöscht gewinnt gegen Feldänderungen mit älterem Zeitstempel. Eine spätere Änderung hebt eine Löschung nicht auf (meine Entscheidung: Gelöschtes bleibt gelöscht, so entstehen keine wiederbelebten Halbreste). Nach der Antwort wird der `ausgang` geleert.
2. **Abrufen:** Alle Zeilen mit `seq > merkpunkt` werden geholt und lokal nach denselben Regeln zusammengeführt, dann wird der Merkpunkt weitergesetzt. Die Regel für das Zusammenführen ist **eine** reine TypeScript-Funktion. Die SQL-Funktion bildet sie nach, und gemeinsame Testfälle prüfen beide.
3. **Lückenlose `seq`:** Werte, die zwar früher vergeben, aber später bestätigt werden, dürfen keine Abrufe überspringen. Dazu ordnet `sync_schreiben` Schreibungen pro Gruppe mit `pg_advisory_xact_lock` hintereinander an. Bei zwei Nutzern kostet das nichts.
4. **Auslöser:** App-Start, Änderung (mit kurzer Verzögerung), Rückkehr in die App oder ins Netz, Supabase Realtime (eine Meldung über `eintraege`, gefiltert per RLS, löst einen Abruf aus) und als Rückfall alle 60 s, solange die App sichtbar ist.
5. **Mehrere Tabs:** Die gemeinsame IndexedDB ist führend. Ein `BroadcastChannel` meldet anderen Tabs Änderungen, und nur ein Tab synchronisiert gleichzeitig (Web Locks API).
6. **Offline:** Alles funktioniert lokal weiter, der `ausgang` wächst und wird später gesendet. Wiederholungen warten mit wachsendem Abstand.
7. **Ältere App-Version trifft neuere Daten:** Unbekannte Felder in `daten` bleiben beim Zusammenführen erhalten und gehen nicht verloren. Unbekannte Typen werden ignoriert und bleiben gespeichert.

### 6.5 Login und Einladung

- Supabase Auth mit **E-Mail und Kennwort** (`signInWithPassword`). Im Dashboard ist „Allow new users to sign up“ **aus**, und es werden keine Mails verschickt. Der Eigentümer legt die Konten über *Authentication → Users → Add user* mit **Auto Confirm** und einem Start-Kennwort an und gibt dieses persönlich weiter. Danach kommen die Konten per `einrichtung.sql` in die Gruppe.
- **Kennwort ändern** auf der Konto-Seite (`updateUser({ password })`). Nach der ersten Anmeldung mit dem Start-Kennwort fordert die App dazu auf (Merker in `user_metadata`). Kennwörter brauchen mindestens 12 Zeichen, eingestellt im Dashboard und geprüft in der App. Die Felder sind für Passwortmanager ausgezeichnet (`autocomplete` mit `username`, `current-password` und `new-password`).
- **Kennwort vergessen:** Ohne Mailversand gibt es keinen Link zum Zurücksetzen. Der Eigentümer setzt im Dashboard ein neues Start-Kennwort, und die App sagt das an dieser Stelle.
- Gegen das Durchprobieren von Kennwörtern hilft die eingebaute Begrenzung der Anmeldeversuche. Die Prüfung auf geleakte Kennwörter gibt es nur im Bezahltarif. Deshalb verlangt die App die Mindestlänge.
- Die Sitzung wird in localStorage gespeichert und automatisch verlängert. Man bleibt also angemeldet, auch offline.
- Der Supabase-URL und der öffentliche Schlüssel (anon/publishable) sind **keine Secrets**. Sie kommen über `VITE_SUPABASE_URL` und `VITE_SUPABASE_KEY` (publishable- bzw. anon-Schlüssel) in den Build, lokal aus `.env.local` (von Git ausgeschlossen), in GitHub Actions aus Repository-Variablen. Die Sicherheit hängt allein an RLS. Der `service_role`-Schlüssel kommt nie in die App und nie ins Repo.

### 6.6 Lokale Pläne übernehmen

- Nach dem **ersten** Login auf einem Gerät mit lokalen Plänen erscheint der Dialog „Deine N Pläne auf diesem Gerät in den gemeinsamen Bereich übernehmen?“ mit einer Auswahl pro Plan. Der Dialog lässt sich später unter *Konto* erneut öffnen.
- **Ohne doppelte Einträge:** Die Übernahme verwendet die **vorhandenen IDs** von Plänen und Einträgen. Ein zweiter Versuch, auch von einem anderen Gerät mit einer Kopie desselben Backups, überschreibt deshalb nur gleiche Einträge, statt neue anzulegen. Die Zeitstempel der Übernahme sind ältere Werte (Feld-Zeitstempel = Zeitpunkt der Übernahme). Bei gleicher ID gewinnt also der neuere Stand in der Gruppe, wenn er schon weiterbearbeitet wurde (meine Entscheidung). Plan-IDs, die doppelt vorkommen, aber zu verschiedenen Plänen gehören (vgl. Audit Nr. 7), werden vorher erkannt und bekommen neue IDs.
- Existiert in der Gruppe schon ein **inhaltlich gleicher** Plan mit anderer ID (gleicher Name und gleiches Planungsjahr), fragt die App: „zusammenführen“, „als eigenen Plan übernehmen“ oder „überspringen“. Beim Zusammenführen werden Blöcke mit gleichem Zeitraum, gleicher Person und gleichem Namen nicht doppelt angelegt.
- Die lokalen Daten werden **nicht gelöscht**.

### 6.7 Sync-Status in der Oberfläche

Die bisherige Statusanzeige in der Kopfzeile bekommt neue Zustände: „Synchron ✓“, „Wird synchronisiert …“, „Offline – N Änderungen warten“, „Nicht synchronisiert – Details“ (zum Beispiel bei abgelaufener Anmeldung, abgelehntem Eintrag oder falsch gehender Uhr) und „Server nicht erreichbar“. Ist der Browser online und der Server antwortet trotzdem nicht, kann ein pausiertes Projekt die Ursache sein. Das sagt der Hilfetext in der Detailansicht. Einen eigenen Zustand „pausiert“ gibt es nicht, weil die App ihn nicht sicher erkennen kann. Antippen öffnet eine kleine Ansicht mit dem Zeitpunkt des letzten Abgleichs, der Zahl offener Änderungen und dem Knopf „Jetzt synchronisieren“. Ohne Login bleibt die heutige Anzeige.

### 6.8 Abmelden und Konto löschen

> **Teilweise überholt:** Konto löschen läuft über die SQL-Funktion `konto_loeschen()`, nicht über eine Edge Function, und es gibt keine Backups im privaten Repo (siehe Zeile 18 oben und die Abweichung im Plan, Zeile 202). Beim Abmelden blockieren nur wartende Änderungen; abgelehnte bekommen einen eigenen Hinweis und lassen sich verwerfen.

- **Abmelden:** Gibt es nicht gesendete Änderungen, warnt die App und bietet an, erst zu synchronisieren. Danach werden die lokale Sync-Datenbank des Kontos und die Sitzung gelöscht, damit auf geteilten Geräten nichts liegen bleibt. Die lokalen Pläne des Gast-Modus bleiben.
- **Konto löschen** (unter *Konto*, mit Bestätigung durch Eintippen): eine Supabase Edge Function `konto-loeschen`. Sie prüft das JWT, entfernt die Mitgliedschaft und löscht den Auth-Nutzer mit dem `service_role`-Schlüssel, der nur als Secret der Function hinterlegt ist. **Die Pläne gehören der Gruppe** und bleiben für das andere Mitglied erhalten. Ist man das letzte Mitglied, werden Gruppe und Einträge gelöscht. Danach meldet die App ab, wie oben beschrieben. Vorher bietet sie an, einen JSON-Export zu speichern.
- Die Datenschutz-Seite erklärt, was wo gespeichert wird: Supabase in Frankfurt, E-Mail-Adresse, Plandaten, Backups im privaten Repo. Es werden keine Mails verschickt.

### 6.9 Backups

> **Überholt:** Die Server-Backups entfallen (Entscheidung des Eigentümers am 02.12.2026, siehe Zeile 18 oben). Es bleibt nur der Ping gegen das Pausieren. Gesichert wird über „Backup speichern“ in der App.

- **Eigenes privates Repo** `henrikkt/urlaubsplaner-backup` mit eigenem Workflow und eigenen Secrets.
- Täglich (cron) per GitHub Action: `pg_dump --data-only` der Tabellen `gruppen`, `mitglieder` und `eintraege`. Die Verbindung läuft über eine **eigene Datenbankrolle `backup_leser`** mit LOGIN und nur SELECT. Kein BYPASSRLS, denn das darf die `postgres`-Rolle bei Supabase nicht vergeben. Stattdessen gibt es eigene Lese-Regeln `TO backup_leser USING (true)` auf den drei Tabellen. Der Zugang liegt als Secret im Backup-Repo. Verbunden wird über den **Session-Pooler** (Port 5432, Nutzer `backup_leser.<projekt-ref>`), weil die direkte Verbindung nur über IPv6 erreichbar ist und GitHub-Runner kein IPv6 haben.
- **Konten im Backup:** Die Tabelle `auth.users` wird nicht gesichert, weil der Zugriff darauf heikel ist. Stattdessen führt `mitglieder` eine Spalte `email`, die `einrichtung.sql` befüllt. Bei einer Wiederherstellung werden die Konten neu eingeladen, und die Mitgliedschaften werden über die E-Mail-Adresse den neuen `user_id`s zugeordnet. Das Skript `wiederherstellen.sql` liegt im Backup-Repo.
- **Gegen das Pausieren:** Derselbe Workflow ruft zusätzlich `ping()` über die REST-API auf. Ob ein reiner Datenbank-Dump zählt, ist unklar. API-Aufrufe zählen sicher. Geprüft wird das **schon in Etappe 2**: Ein vorläufiger Ping-Workflow läuft ab dem Anlegen des Projekts.
- **Verschlüsselung mit `age`** an einen öffentlichen Schlüssel, der im Backup-Repo liegt. Der **private Schlüssel ist nur beim Eigentümer** (Passwortmanager und Ausdruck) und **nie auf GitHub**. Abgelegt wird `backups/JJJJ/MM/urlaubsplaner-JJJJ-MM-TT.sql.age`. Aufbewahrt werden die letzten 30 Tagessicherungen und unbegrenzt die vom Monatsersten. Ein Datenbankdump ohne Schema ist nur wenige KB groß, das Repo wächst also kaum.
- Der Job meldet Fehler per GitHub-Benachrichtigung (fehlgeschlagener Workflow) und gilt zugleich als **Aktivität gegen das Pausieren**. Das wird in Phase 1 geprüft: Nach 8 Tagen ohne Nutzung muss das Projekt noch aktiv sein.
- Das **Schema** steckt als Migration im App-Repo (`supabase/migrations/*.sql`), es kann also aus dem Repo neu aufgebaut werden.
- **Wiederherstellungstest** (lokal, ohne Docker): Entschlüsseln mit `age -d -i schluessel.txt`, Schema-Migrationen und Dump in einen frischen Postgres laden (portable Postgres-Binaries von EnterpriseDB als ZIP oder PGlite), dann mit einem Prüfskript die Zahl der Einträge pro Gruppe und eine Stichprobe vergleichen. Schritte und Ergebnis kommen in die README des Backup-Repos. Die README des App-Repos verweist darauf.

### 6.10 Sicherheit

- **CSP:** `connect-src 'self' https://<ref>.supabase.co wss://<ref>.supabase.co`. Die Projektadresse wird beim Build eingesetzt. Sonst bleibt die CSP unverändert: keine Inline-Skripte, keine fremden Skripte oder Schriften.
- **Keine Secrets im Repo:** Nach jeder Etappe läuft ein Prüfskript (`scripts/geheimnis-pruefung.mjs`), das nach JWT-Mustern, `service_role`, `sb_secret_`, Verbindungsadressen mit Kennwort, privaten `age`-Schlüsseln und ähnlichem sucht. Es läuft auch in CI.
- **Keine echten Plandaten** in Tests, Fixtures oder Screenshots, nur erfundene Namen. Die E2E-Testkonten haben Adressen nach dem Muster `…+test1@…`, die nur lokal in `.env.local` stehen.
- **Dependabot** für npm und Actions gibt es schon. Ergänzt wird eine Prüfung für Pull Requests (Typecheck, Lint, Unit-Tests, RLS-Tests, `npm audit --audit-level=critical`).
- **Neue Abhängigkeiten:** `@supabase/supabase-js` (Laufzeit), `@electric-sql/pglite` (nur für Tests). Die Lint-Einrichtung (Oxlint) und `.gitattributes` aus dem Audit-Branch werden übernommen, siehe 11.

### 6.11 Tests

- **Unit-Tests (Vitest):** HLC, Zusammenführen (vertauschbar, ein zweites Anwenden ändert nichts, Löschungen), Vergleich von Plan und Einträgen in beide Richtungen ohne Verlust, Plan-Ansicht, Übernahme ohne doppelte Einträge, Ausgang und Wiederholung.
- **Tests für Zugriffsregeln und Zusammenführen in SQL (Vitest + PGlite):** Die echten Migrationen werden in PGlite geladen. Dazu kommt ein kleines Gerüst für `auth.uid()` und die Rollen `anon` und `authenticated`. Geprüft wird: Fremde Gruppen sind unsichtbar, `anon` sieht nichts, direktes Schreiben scheitert, `sync_schreiben` führt Felder richtig zusammen und lehnt Zeitstempel aus der Zukunft ab, `mitglieder` lässt sich nicht verändern. Dieselben Fälle wie beim TypeScript-Zusammenführen.
- **Kurztest gegen das echte Projekt** (Skript, lokal, nur mit `.env.local`): Ein Testkonto ohne Gruppe und der öffentliche Schlüssel ohne Login sehen beide 0 Zeilen.
- **E2E mit zwei Nutzern (Playwright, zwei Browser-Kontexte), gegen das echte Supabase-Projekt** mit einer **eigenen Testgruppe** und zwei Testkonten. Die Testkonten melden sich mit Kennwort an, ihre Zugangsdaten liegen **nur lokal** in `.env.local`. Für die Tests wird der `service_role`-Schlüssel nicht gebraucht. Geleert wird die Testgruppe mit einer Funktion `testgruppe_leeren()`, die nur in einer Gruppe namens `__test__` und nur für deren Mitglieder wirkt. Fälle: A ändert, B sieht es. Beide ändern gleichzeitig verschiedene Felder desselben Blocks, beides bleibt. Beide ändern dasselbe Feld, der spätere Stand gewinnt auf beiden Geräten. B offline (`context.setOffline(true)`) ändert und löscht, A ändert, nach dem Wiederverbinden sind beide gleich. Übernahme lokaler Pläne ohne doppelte Einträge. Abmelden mit wartenden Änderungen. Gast-Modus unverändert (bestehende E2E-Tests laufen weiter). Die Testgruppe wird danach geleert.
- Die bestehenden E2E-Tests laufen weiter gegen den Pages-Build ohne Login.

## 7. Phasen

**Phase 1: Gemeinsamer Plan mit Login, Sync und Backup** (Etappen, jeweils Commit, Typecheck, Lint und Tests grün)

| Etappe | Inhalt |
|---|---|
| 0 | Grundlage: Übernahme der Audit-Commits für cross-spawn, `.gitattributes` mit Kontrasttest und Lint, falls freigegeben (11). `CLAUDE.md` und `docs/fortschritt.md` anlegen. Klären, warum `npm test` im Hauptordner gerade **alle 13 Testdateien** mit `TypeError: Cannot read properties of undefined (reading 'config')` beim ersten `describe` abbricht. Im Audit-Worktree laufen dieselben Tests, vermutlich ist also die Installation in `node_modules` die Ursache. Prüfskript für Secrets. Prüfung für Pull Requests (ohne Deploy). |
| 1 | Planschema 4 (IDs für Feiertage). Zerlegung in Einträge und Plan-Ansicht. HLC. TypeScript-Funktion für das Zusammenführen mit Tests. Noch kein Netzwerk. |
| 2 | **Zuerst zwei kurze Proben** (Wegwerf-Code): (a) Greift RLS in PGlite nach `SET ROLE authenticated` wie in Postgres, auch bei security definer? Wenn nicht, laufen die SQL-Tests gegen die Testgruppe im echten Projekt. (b) Am echten Projekt: Funktioniert der Kennwort-Login für ein Konto, das per „Add user“ mit Auto Confirm angelegt wurde, während die Registrierung abgeschaltet ist? Und scheitert `signUp` dabei wirklich? Danach: Supabase-Migrationen (Tabellen, RLS, `sync_schreiben`, `ping`, Rolle `backup_leser`), Tests mit PGlite, `einrichtung.sql`. **Der Eigentümer legt das Projekt an** (Anleitung in `docs/supabase-einrichtung.md`). Kurztest gegen das echte Projekt. Ping-Workflow gegen das Pausieren. |
| 3 | Lokale Sync-Datenbank, Ausgang, Sync-Ablauf (Senden, Abrufen, Realtime, mehrere Tabs, Offline), neuer Zweig in `usePlan`. |
| 4 | Login mit Kennwort, Kennwort ändern, Konto-Seite, Sync-Status, Abmelden, Konto löschen (Edge Function; **überholt**, siehe 6.8: SQL-Funktion `konto_loeschen()`), CSP, Texte auf der Datenschutz-Seite. |
| 5 | Übernahme lokaler Pläne ohne doppelte Einträge. |
| 6 | E2E mit zwei Nutzern einschließlich Offline. Layoutprüfung bei 375 px und Desktop. |
| 7 | Backup-Repo, Workflow, age-Schlüssel (**Der Eigentümer erzeugt das Schlüsselpaar**), Wiederherstellungstest und README. |
| 8 | Abschluss: Gesamtreview des Branches (opus), Dokumentation, Freigabe durch den Eigentümer. Erst danach Push, Merge und Deploy mit gesetzten Repository-Variablen. |

**Phase 2 (nach Freigabe von Phase 1):** ausgewählte Punkte aus der App-Überarbeitung (12) und die verbleibenden Audit-Aufgaben nach Einordnung durch den Eigentümer (11).

**Was der Eigentümer selbst tun muss** (alles mit Schritt-für-Schritt-Anleitung): ein Supabase-Projekt in Frankfurt anlegen und die Registrierung abschalten, die Konten für sich, die Partnerin und zwei Testkonten anlegen, das `age`-Schlüsselpaar erzeugen und den privaten Schlüssel sicher ablegen, das private Backup-Repo anlegen und dessen Secrets setzen, die Repository-Variablen im App-Repo setzen.

## 8. Meine Entscheidungen, bitte prüfen

1. Eine Tabelle `eintraege` mit `jsonb` statt einer Tabelle pro Art (5.3).
2. Gelöschtes bleibt gelöscht. Eine spätere Bearbeitung auf einem anderen Gerät belebt den Eintrag nicht wieder (6.4).
3. Aktive Variante und aktiver Plan sind Ansichtseinstellungen pro Gerät und werden nicht synchronisiert (6.2).
4. Personen im Plan (p1/p2) bleiben reine Daten und sind nicht mit den Konten verknüpft.
5. Bei der Übernahme gewinnt in der Gruppe der neuere Stand, und bei gleichem Namen und Jahr wird nachgefragt (6.6).
6. Beim Abmelden wird die lokale Kopie der Gruppendaten gelöscht (6.8).
7. Ohne Mailversand setzt der Eigentümer ein vergessenes Kennwort im Dashboard zurück (6.5).
8. Die E2E-Tests mit zwei Nutzern laufen gegen das echte Projekt mit einer eigenen Testgruppe, die SQL-Regeln testet PGlite ohne Docker (6.11). Die Alternative wäre, Docker Desktop zu installieren und Supabase lokal zu betreiben. Das hält das echte Projekt frei von Testkonten, ist aber eine schwere Abhängigkeit.
9. Beim Konto-Löschen bleiben die Pläne der Gruppe für das andere Mitglied erhalten (6.8).
10. Planschema bleibt 3, Feiertags-IDs sind optional (6.2). Der Gast-Modus bleibt damit unberührt.
11. Import mit Login = immer neue Pläne mit neuen IDs. „Alle Daten löschen“ mit Login betrifft nur das Gerät (6.1).
12. Genau eine Gruppe pro Konto (6.2).
13. `sync_schreiben` als security definer ohne Schreibregeln, ungültige Zeilen werden einzeln abgelehnt, die HLC wird an die Serverzeit angeglichen (6.2).
14. Das Backup enthält keine `auth.users`, Konten werden über `mitglieder.email` neu zugeordnet (6.9).

*Nach dem Gegenlesen (02.12.) korrigiert:* BYPASSRLS ist bei Supabase nicht möglich, deshalb eigene Lese-Regeln. Die Verbindung für das Backup läuft über den Session-Pooler (IPv4). Gegen das Pausieren hilft ein REST-Ping. Der frühere Widerspruch „security invoker, aber kein direktes Schreiben“ ist aufgelöst. Der Zustand „Server pausiert“ entfällt. Für PGlite und den Code-Login gibt es frühe Proben in Etappe 2.

## 9. Dem Umsetzer überlassen

Format der HLC-Zeichenkette, Aufbau der Module in `src/sync/`, Wahl zwischen `idb-keyval` und eigenem IndexedDB-Code, genaue Wartezeiten, Texte in der Oberfläche im bestehenden Ton „Sommer & Sonne“, Gestaltung von Konto-Seite und Statusansicht im bestehenden Design, Aufbau des PGlite-Gerüsts für `auth`.

## 10. Risiken

- **Pausieren:** Bleibt das Projekt trotz Backup-Job pausiert, läuft die App lokal weiter, und der Status zeigt „Server pausiert“. Neu starten lässt es sich mit einem Klick im Dashboard. Prüfung in Phase 1.
- **iOS:** Safari und die installierte App können getrennte Speicher haben (Audit V6). Mit Login ist das weniger schlimm, weil die Daten aus der Cloud kommen. Man muss sich aber in jedem Kontext anmelden.
- **Uhrzeit des Geräts:** Die HLC fängt Zeitabweichungen ab. Zeitstempel mehr als 1 Stunde in der Zukunft lehnt der Server ab.
- **Größe des Pakets:** `supabase-js` bringt etwa 50 KB gzip mit. Es wird nur geladen, wenn jemand angemeldet ist oder die Konto-Seite öffnet (`import()`), Gäste laden es also nicht.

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

## 13. Später

- Eigene Konten für Vater und Freunde, also mehrere Gruppen und eine Einladung per Link, die man in der App annimmt
- Änderungsverlauf „wer hat was geändert“ (Grundlage: `geaendert_von`, eine Verlaufstabelle per Trigger)
- Benachrichtigungen (Web Push) bei Änderungen der anderen Person
- Rechte in der Gruppe (nur lesen)
- Gelöschte Pläne und Blöcke wiederherstellen (Papierkorb aus den Löschmarkierungen)
- Personen im Plan mit Konten verknüpfen („Ich“-Ansicht, eigener Antragsstatus)
- Server-Modus fürs WLAN entfernen (durch den Sync überholt)
- Markierte gelöschte Einträge nach 90 Tagen endgültig entfernen
- Passkeys als zweite Login-Art
- Migration auf einen Bezahltarif oder eine andere EU-Plattform, falls das Pausieren stört
