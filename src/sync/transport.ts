// Transport zwischen Sync-Motor und Server. Der echte Transport (Supabase) kommt in Aufgabe 3.3,
// hier steht die Schnittstelle und ein Testserver im Arbeitsspeicher, der `sync_schreiben` nachbildet.

import type { Eintrag, EintragTyp } from './eintraege';
import { hlcMs, istHlc } from './hlc';
import { fuehreZusammen, type Schreibung } from './zusammenfuehren';

export interface SchreibAntwort {
  serverzeit: number;
  abgelehnt: { index: number; grund: string }[];
  seq_max: number;
}

export interface SyncTransport {
  schreibe(s: Schreibung[]): Promise<SchreibAntwort>;
  hole(gruppeId: string, nachSeq: number, limit: number): Promise<(Eintrag & { seq: number })[]>;
  /** Realtime-Hinweis „es gibt Neues“; die Rückgabe meldet wieder ab */
  beiAenderung(gruppeId: string, fn: () => void): () => void;
}

/**
 * Fehler des Transports, getrennt nach Art (der Motor setzt daraus den Zustand).
 * Jeder Transport MUSS Netzfehler (kein Netz, Zeitüberschreitung, fetch-Fehler) als
 * `TransportFehler('offline')` und 401/JWT-Fehler als `TransportFehler('anmeldung')` werfen,
 * alles andere als `'server'`. Andere Fehlerarten zeigt der Motor nur als Serverfehler.
 */
export class TransportFehler extends Error {
  constructor(
    readonly art: 'offline' | 'anmeldung' | 'server',
    text: string,
  ) {
    super(text);
    this.name = 'TransportFehler';
  }
}

/** Grund, den `sync_schreiben` bei Zeitstempeln weit in der Zukunft nennt (der Motor erkennt ihn daran) */
export const GRUND_ZUKUNFT = 'Zeitstempel liegt mehr als 24 Stunden in der Zukunft';
export const GRUND_KEIN_MITGLIED = 'Kein Mitglied dieser Gruppe';

const TYPEN: readonly string[] = ['plan', 'person', 'variante', 'block', 'besonderer_tag', 'ferien', 'feiertag'];
const TAG_MS = 86_400_000;
const MAX_PAKET = 500;
const MAX_GROESSE = 16384;

type Gespeichert = Eintrag & { seq: number };

const istObjekt = (w: unknown): w is Record<string, unknown> => typeof w === 'object' && w !== null && !Array.isArray(w);
const idOk = (w: unknown) => typeof w === 'string' && w.length >= 1 && w.length <= 100;

/**
 * Server im Arbeitsspeicher für Tests. Gleiche Regeln wie `sync_schreiben`: Mitgliedschaft,
 * Prüfung der Felder, 24-Stunden-Grenze, höchstens 500 pro Aufruf, `seq` nur bei echter Änderung.
 * `offline` enthält Nutzer-IDs, deren Transport dann mit `TransportFehler('offline')` scheitert.
 */
export class SpeicherServer {
  readonly offline = new Set<string>();
  private readonly gruppen = new Map<string, Map<string, Gespeichert>>();
  private readonly abos = new Map<string, Set<{ userId: string; fn: () => void }>>();
  private seq = 0;

  constructor(private readonly jetzt: () => number = Date.now) {}

  /** Einträge einer Gruppe (Kopie), für Prüfungen in Tests */
  eintraegeVon(gruppeId: string): Gespeichert[] {
    return structuredClone([...(this.gruppen.get(gruppeId)?.values() ?? [])]);
  }

  transportFuer(userId: string, gruppen: string[]): SyncTransport {
    const mitglied = (g: unknown) => typeof g === 'string' && gruppen.includes(g);
    const pruefeOnline = () => {
      if (this.offline.has(userId)) throw new TransportFehler('offline', 'Keine Verbindung zum Server');
    };
    return {
      schreibe: async (s) => {
        pruefeOnline();
        return this.schreibe(mitglied, s);
      },
      hole: async (gruppeId, nachSeq, limit) => {
        pruefeOnline();
        if (!mitglied(gruppeId)) return [];
        const alle = [...(this.gruppen.get(gruppeId)?.values() ?? [])].filter((e) => e.seq > nachSeq);
        alle.sort((a, b) => a.seq - b.seq);
        return structuredClone(alle.slice(0, limit));
      },
      beiAenderung: (gruppeId, fn) => {
        const abo = { userId, fn };
        const menge = this.abos.get(gruppeId) ?? new Set();
        menge.add(abo);
        this.abos.set(gruppeId, menge);
        return () => {
          menge.delete(abo);
        };
      },
    };
  }

  /** Anzahl offener Realtime-Abos (für Tests) */
  aboAnzahl(gruppeId: string): number {
    return this.abos.get(gruppeId)?.size ?? 0;
  }

  private pruefe(mitglied: (g: unknown) => boolean, e: unknown, grenze: number): string | null {
    if (!istObjekt(e)) return 'Änderung ist kein Objekt';
    if (!mitglied(e.gruppe_id)) return GRUND_KEIN_MITGLIED;
    if (typeof e.typ !== 'string' || !TYPEN.includes(e.typ)) return 'Unbekannter Typ';
    if (!idOk(e.plan_id)) return 'plan_id ist leer oder zu lang';
    if (!idOk(e.id)) return 'id ist leer oder zu lang';
    if (!istObjekt(e.daten)) return 'daten ist kein Objekt';
    if (!istObjekt(e.zeiten)) return 'zeiten ist kein Objekt';
    if (e.geloescht !== null && e.geloescht !== undefined && !istHlc(e.geloescht)) return 'Ungültiger Zeitstempel (geloescht)';
    if (Object.values(e.zeiten).some((z) => !istHlc(z))) return 'Ungültiger Zeitstempel in zeiten';
    const alle = [...Object.values(e.zeiten as Record<string, string>), ...(typeof e.geloescht === 'string' ? [e.geloescht] : [])];
    if (alle.some((z) => hlcMs(z) > grenze)) return GRUND_ZUKUNFT;
    return null;
  }

  private schreibe(mitglied: (g: unknown) => boolean, aenderungen: Schreibung[]): SchreibAntwort {
    if (aenderungen.length > MAX_PAKET) throw new TransportFehler('server', 'Höchstens 500 Änderungen pro Aufruf');
    const serverzeit = this.jetzt();
    const grenze = serverzeit + TAG_MS;
    const abgelehnt: SchreibAntwort['abgelehnt'] = [];
    let seqMax = 0;
    let geaendert = false;
    aenderungen.forEach((roh, index) => {
      const e = structuredClone(roh);
      const grund = this.pruefe(mitglied, e, grenze);
      if (grund) {
        abgelehnt.push({ index, grund });
        return;
      }
      const tabelle = this.gruppen.get(e.gruppe_id) ?? new Map<string, Gespeichert>();
      this.gruppen.set(e.gruppe_id, tabelle);
      const schluessel = `${e.plan_id}|${e.typ as EintragTyp}|${e.id}`;
      const alt = tabelle.get(schluessel);
      const neu = fuehreZusammen(alt, { ...e, geloescht: e.geloescht ?? null });
      if (JSON.stringify(neu).length > MAX_GROESSE) {
        abgelehnt.push({ index, grund: 'Eintrag ist zu groß (Größe über 16 KB)' });
        return;
      }
      const gleich =
        alt !== undefined &&
        JSON.stringify([alt.daten, alt.zeiten, alt.geloescht]) === JSON.stringify([neu.daten, neu.zeiten, neu.geloescht]);
      if (gleich) return;
      const seq = ++this.seq;
      tabelle.set(schluessel, { ...neu, seq });
      seqMax = Math.max(seqMax, seq);
      geaendert = true;
    });
    if (geaendert) this.benachrichtige(new Set(aenderungen.map((a) => a.gruppe_id)));
    return { serverzeit, abgelehnt, seq_max: seqMax };
  }

  private benachrichtige(gruppen: Set<string>): void {
    for (const g of gruppen) {
      for (const abo of this.abos.get(g) ?? []) {
        if (this.offline.has(abo.userId)) continue;
        queueMicrotask(abo.fn);
      }
    }
  }
}
