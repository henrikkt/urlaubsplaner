// Dünner React-Mantel um `KontoDienst`: ein gemeinsamer Dienst für die ganze App.
// Ohne Supabase-Einstellungen bleibt alles aus, und es wird nichts geladen.

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { LokaleSyncDb } from '../sync/lokaleDb';
import { KONTO_AUS, KontoDienst, type KontoAnsicht, type KontoClient, type KontoZustand } from './konto';
import { holeSupabase, SYNC_VERFUEGBAR } from './supabase';

const AUS: KontoZustand = { art: 'aus' };

/** Noch nicht gesendete und vom Server abgelehnte Änderungen */
async function zaehleAusgang(userId: string): Promise<{ wartend: number; abgelehnt: number }> {
  const db = await LokaleSyncDb.oeffne(userId);
  try {
    const zeilen = await db.ausgang();
    const abgelehnt = zeilen.filter((z) => z.abgelehnt !== undefined).length;
    return { wartend: zeilen.length - abgelehnt, abgelehnt };
  } finally {
    db.schliesse();
  }
}

function browserMerkzettel() {
  return {
    get: (k: string) => {
      try {
        return window.localStorage.getItem(k);
      } catch {
        return null;
      }
    },
    set: (k: string, v: string) => {
      try {
        window.localStorage.setItem(k, v);
      } catch {
        // Speicher voll oder gesperrt: dann fehlt offline nur die gemerkte Gruppe
      }
    },
    entferne: (k: string) => {
      try {
        window.localStorage.removeItem(k);
      } catch {
        // egal
      }
    },
  };
}

let dienst: KontoDienst | null = null;
function holeDienst(): KontoDienst | null {
  if (!SYNC_VERFUEGBAR) return null;
  dienst ??= new KontoDienst({
    holeClient: () => holeSupabase() as unknown as Promise<KontoClient>,
    zaehleAusgang,
    loescheDb: (id) => LokaleSyncDb.loesche(id),
    speicher: browserMerkzettel(),
    istOnline: () => typeof navigator === 'undefined' || navigator.onLine !== false,
  });
  return dienst;
}

export function useKonto(): KontoAnsicht {
  const d = holeDienst();
  const zustand = useSyncExternalStore(
    (fn) => d?.beiAenderung(fn) ?? (() => undefined),
    () => d?.zustand ?? AUS,
  );
  useEffect(() => {
    void d?.starte();
  }, [d]);
  return useMemo<KontoAnsicht>(() => {
    if (!d) return KONTO_AUS;
    return {
      ...zustand,
      anmelden: (e, k) => d.anmelden(e, k),
      abmelden: (o) => d.abmelden(o),
      aendereKennwort: (n) => d.aendereKennwort(n),
      loescheKonto: (b) => d.loescheKonto(b),
    };
  }, [d, zustand]);
}
