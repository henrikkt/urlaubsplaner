// Regel fürs Zusammenführen: pro Feld gewinnt der spätere Zeitstempel (Last-Writer-Wins).
// Reine Funktion; dieselbe Regel steckt in der Postgres-Funktion `sync_schreiben`,
// beide laufen gegen `zusammenfuehren-faelle.json`.

import type { Eintrag, EintragTyp } from './eintraege';
import type { Hlc } from './hlc';

/** Eingehende Änderung mit Zeitstempeln (so geht sie auch an den Server) */
export interface Schreibung {
  gruppe_id: string;
  plan_id: string;
  typ: EintragTyp;
  id: string;
  daten: Record<string, unknown>;
  zeiten: Record<string, Hlc>;
  geloescht: Hlc | null;
}

function spaeter(a: Hlc | null, b: Hlc | null): Hlc | null {
  if (a === null) return b;
  if (b === null) return a;
  return a >= b ? a : b;
}

/**
 * Wendet eine Schreibung auf den bisherigen Eintrag an. Nur Felder mit Zeitstempel in `s.zeiten`
 * zählen. Gleicher Zeitstempel ändert nichts, Gelöschtes bleibt gelöscht, unbekannte Felder bleiben.
 */
export function fuehreZusammen(vorher: Eintrag | undefined, s: Schreibung): Eintrag {
  const daten: Record<string, unknown> = { ...vorher?.daten };
  const zeiten: Record<string, Hlc> = { ...vorher?.zeiten };
  for (const [feld, zeit] of Object.entries(s.zeiten)) {
    const alt = vorher?.zeiten[feld];
    if (alt === undefined || zeit > alt) {
      daten[feld] = s.daten[feld] ?? null;
      zeiten[feld] = zeit;
    }
  }
  return {
    plan_id: s.plan_id,
    typ: s.typ,
    id: s.id,
    daten,
    zeiten,
    geloescht: spaeter(vorher?.geloescht ?? null, s.geloescht),
  };
}
