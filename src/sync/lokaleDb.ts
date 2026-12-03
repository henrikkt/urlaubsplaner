// Lokale Sync-Datenbank (IndexedDB, eine pro Konto): Einträge, Ausgang und Metadaten.
// Alles, was zusammengehört, geschieht in EINER Transaktion, damit nach einem Absturz
// weder halbe Einträge noch ein verlorener Ausgang zurückbleiben.

import { eintragsSchluessel, type Eintrag } from './eintraege';
import { neueGeraeteId, type HlcZustand } from './hlc';
import { fuehreZusammen, type Schreibung } from './zusammenfuehren';

export interface AusgangsEintrag {
  nr?: number;
  schreibung: Schreibung;
  abgelehnt?: string;
}

export interface SyncMeta {
  geraet: string;
  hlc: HlcZustand;
  merkpunkt: number;
  gruppeId: string | null;
  aktiverPlanId: string | null;
  ansicht: Record<string, { aktiveVariante?: string }>;
  letzterAbgleich: string | null;
  /** Serverzeit minus Geräteuhr in ms (zuletzt gelernt); 0, solange unbekannt */
  serverVersatz: number;
  /** Zeitpunkt des letzten Datei-Backups (ISO), nur wenn schon eines gemacht wurde */
  letztesBackup?: string;
  /** Der Dialog „Lokale Pläne übernehmen“ wurde schon einmal angeboten (nur gesetzt, wenn true) */
  uebernahmeAngeboten?: true;
}

const DB_VERSION = 1;
const META_SCHLUESSEL = 'meta';
const GERAET_MUSTER = /^[a-z0-9]{8}$/;
const MAX_MS = 9_999_999_999_999;
const MAX_ZAEHLER = 9999;

const dbName = (userId: string) => `urlaubsplaner-sync-${userId}`;

function anfrage<T>(a: IDBRequest<T>): Promise<T> {
  return new Promise((ok, fehler) => {
    a.onsuccess = () => ok(a.result);
    a.onerror = () => fehler(a.error);
  });
}

function transaktionEnde(tx: IDBTransaction): Promise<void> {
  return new Promise((ok, fehler) => {
    tx.oncomplete = () => ok();
    tx.onerror = () => fehler(tx.error);
    tx.onabort = () => fehler(tx.error ?? new Error('Transaktion abgebrochen'));
  });
}

function hlcIstGueltig(h: unknown, geraet: string): h is HlcZustand {
  if (typeof h !== 'object' || h === null) return false;
  const z = h as Record<string, unknown>;
  return (
    Number.isSafeInteger(z.ms) &&
    (z.ms as number) >= 0 &&
    (z.ms as number) <= MAX_MS &&
    Number.isInteger(z.zaehler) &&
    (z.zaehler as number) >= 0 &&
    (z.zaehler as number) <= MAX_ZAEHLER &&
    z.geraet === geraet
  );
}

/** Geladene Metadaten prüfen: kaputte Uhr oder Geräte-ID werden zurückgesetzt, der Rest bleibt */
function pruefeMeta(roh: unknown): { meta: SyncMeta; geaendert: boolean } {
  const r = (typeof roh === 'object' && roh !== null ? roh : {}) as Partial<SyncMeta>;
  const geraetOk = typeof r.geraet === 'string' && GERAET_MUSTER.test(r.geraet);
  const geraet = geraetOk ? (r.geraet as string) : neueGeraeteId();
  const hlcOk = geraetOk && hlcIstGueltig(r.hlc, geraet);
  const meta: SyncMeta = {
    geraet,
    hlc: hlcOk ? (r.hlc as HlcZustand) : { ms: 0, zaehler: 0, geraet },
    merkpunkt: Number.isSafeInteger(r.merkpunkt) && (r.merkpunkt as number) >= 0 ? (r.merkpunkt as number) : 0,
    gruppeId: typeof r.gruppeId === 'string' ? r.gruppeId : null,
    aktiverPlanId: typeof r.aktiverPlanId === 'string' ? r.aktiverPlanId : null,
    ansicht: typeof r.ansicht === 'object' && r.ansicht !== null && !Array.isArray(r.ansicht) ? r.ansicht : {},
    letzterAbgleich: typeof r.letzterAbgleich === 'string' ? r.letzterAbgleich : null,
    serverVersatz: Number.isSafeInteger(r.serverVersatz) ? (r.serverVersatz as number) : 0,
    ...(typeof r.letztesBackup === 'string' && !Number.isNaN(Date.parse(r.letztesBackup))
      ? { letztesBackup: r.letztesBackup }
      : {}),
    ...(r.uebernahmeAngeboten === true ? { uebernahmeAngeboten: true as const } : {}),
  };
  return { meta, geaendert: !(geraetOk && hlcOk) || roh === undefined };
}

export class LokaleSyncDb {
  private constructor(private readonly db: IDBDatabase) {}

  static oeffne(userId: string): Promise<LokaleSyncDb> {
    return new Promise((ok, fehler) => {
      const a = indexedDB.open(dbName(userId), DB_VERSION);
      a.onupgradeneeded = () => {
        const db = a.result;
        db.createObjectStore('eintraege');
        db.createObjectStore('ausgang', { keyPath: 'nr', autoIncrement: true });
        db.createObjectStore('meta');
      };
      a.onsuccess = () => {
        // Löscht ein anderer Tab die DB (Abmelden, Konto löschen), gibt dieser Tab sie sofort frei
        a.result.onversionchange = () => a.result.close();
        ok(new LokaleSyncDb(a.result));
      };
      a.onerror = () => fehler(a.error);
    });
  }

  async alleEintraege(): Promise<Eintrag[]> {
    const tx = this.db.transaction('eintraege', 'readonly');
    return anfrage(tx.objectStore('eintraege').getAll() as IDBRequest<Eintrag[]>);
  }

  /**
   * Alle Schreibungen zusammenführen und optional in den Ausgang legen, in einer Transaktion.
   * `optionen.abgelehnt` (parallel zu `schreibungen`) legt Zeilen gleich als abgelehnt ab,
   * `optionen.entferneNrs` löscht Ausgangszeilen in derselben Transaktion.
   */
  async wendeAn(
    schreibungen: Schreibung[],
    inAusgang: boolean,
    optionen: { abgelehnt?: (string | undefined)[]; entferneNrs?: number[] } = {},
  ): Promise<void> {
    const tx = this.db.transaction(['eintraege', 'ausgang'], 'readwrite');
    const ende = transaktionEnde(tx);
    try {
      const eintraege = tx.objectStore('eintraege');
      const ausgang = tx.objectStore('ausgang');
      for (const nr of optionen.entferneNrs ?? []) ausgang.delete(nr);
      for (const [i, s] of schreibungen.entries()) {
        const schluessel = eintragsSchluessel(s);
        const vorher = (await anfrage(eintraege.get(schluessel))) as Eintrag | undefined;
        eintraege.put(fuehreZusammen(vorher, s), schluessel);
        if (inAusgang) {
          const grund = optionen.abgelehnt?.[i];
          ausgang.add(grund === undefined ? { schreibung: s } : { schreibung: s, abgelehnt: grund });
        }
      }
    } catch (fehler) {
      // Fehler mitten drin: alles verwerfen, nichts bleibt halb geschrieben
      try {
        tx.abort();
      } catch {
        // Transaktion war schon beendet
      }
      await ende.catch(() => undefined);
      throw fehler;
    }
    await ende;
  }

  /**
   * Ersetzt Zeitstempel eines erneut gesendeten Eintrags durch die neuen (nach einer Uhrkorrektur).
   * Ein Feld wird nur geändert, wenn sein lokaler Zeitstempel noch dem alten gesendeten entspricht;
   * zwischenzeitlich neuere Werte bleiben. Alles in einer Transaktion.
   */
  async ueberschreibeZeiten(paare: { alt: Schreibung; neu: Schreibung }[]): Promise<void> {
    const tx = this.db.transaction('eintraege', 'readwrite');
    const ende = transaktionEnde(tx);
    const store = tx.objectStore('eintraege');
    try {
      for (const { alt, neu } of paare) {
        const schluessel = eintragsSchluessel(alt);
        const e = (await anfrage(store.get(schluessel))) as Eintrag | undefined;
        if (!e) continue;
        for (const [feld, zeit] of Object.entries(alt.zeiten)) {
          if (e.zeiten[feld] === zeit && neu.zeiten[feld] !== undefined) {
            e.zeiten[feld] = neu.zeiten[feld];
            e.daten[feld] = neu.daten[feld] ?? null;
          }
        }
        if (alt.geloescht !== null && e.geloescht === alt.geloescht && neu.geloescht !== null) e.geloescht = neu.geloescht;
        store.put(e, schluessel);
      }
    } catch (fehler) {
      try {
        tx.abort();
      } catch {
        // Transaktion war schon beendet
      }
      await ende.catch(() => undefined);
      throw fehler;
    }
    await ende;
  }

  async ausgang(): Promise<AusgangsEintrag[]> {
    const tx = this.db.transaction('ausgang', 'readonly');
    return anfrage(tx.objectStore('ausgang').getAll() as IDBRequest<AusgangsEintrag[]>);
  }

  async entferneAusAusgang(nrs: number[]): Promise<void> {
    const tx = this.db.transaction('ausgang', 'readwrite');
    const ende = transaktionEnde(tx);
    for (const nr of nrs) tx.objectStore('ausgang').delete(nr);
    await ende;
  }

  /**
   * Verwirft alle abgelehnten Ausgangszeilen samt den zugehörigen lokalen Einträgen und setzt den Merkpunkt
   * zurück, sodass der nächste Abgleich den Serverstand dieser Einträge neu holt (das Zusammenführen ist
   * idempotent, schon bekannte Einträge bleiben unverändert). Alles in einer Transaktion.
   * Liefert die Zahl der verworfenen Zeilen.
   */
  async verwirfAbgelehnte(): Promise<number> {
    const tx = this.db.transaction(['eintraege', 'ausgang', 'meta'], 'readwrite');
    const ende = transaktionEnde(tx);
    try {
      const zeilen = (await anfrage(tx.objectStore('ausgang').getAll() as IDBRequest<AusgangsEintrag[]>)).filter(
        (z) => z.abgelehnt !== undefined,
      );
      if (zeilen.length === 0) {
        await ende;
        return 0;
      }
      const eintraege = tx.objectStore('eintraege');
      for (const z of zeilen) {
        eintraege.delete(eintragsSchluessel(z.schreibung));
        if (z.nr !== undefined) tx.objectStore('ausgang').delete(z.nr);
      }
      const meta = tx.objectStore('meta');
      const { meta: alt } = pruefeMeta(await anfrage(meta.get(META_SCHLUESSEL)));
      meta.put({ ...alt, merkpunkt: 0 }, META_SCHLUESSEL);
      await ende;
      return zeilen.length;
    } catch (fehler) {
      try {
        tx.abort();
      } catch {
        // Transaktion war schon beendet
      }
      await ende.catch(() => undefined);
      throw fehler;
    }
  }

  async markiereAbgelehnt(nr: number, grund: string): Promise<void> {
    const tx = this.db.transaction('ausgang', 'readwrite');
    const ende = transaktionEnde(tx);
    const store = tx.objectStore('ausgang');
    const eintrag = (await anfrage(store.get(nr))) as AusgangsEintrag | undefined;
    if (eintrag) store.put({ ...eintrag, abgelehnt: grund });
    await ende;
  }

  async meta(): Promise<SyncMeta> {
    const tx = this.db.transaction('meta', 'readwrite');
    const ende = transaktionEnde(tx);
    const store = tx.objectStore('meta');
    const { meta, geaendert } = pruefeMeta(await anfrage(store.get(META_SCHLUESSEL)));
    if (geaendert) store.put(meta, META_SCHLUESSEL);
    await ende;
    return meta;
  }

  async setzeMeta(patch: Partial<SyncMeta>): Promise<void> {
    const tx = this.db.transaction('meta', 'readwrite');
    const ende = transaktionEnde(tx);
    const store = tx.objectStore('meta');
    const { meta } = pruefeMeta(await anfrage(store.get(META_SCHLUESSEL)));
    // Auch die neue Uhr wird geprüft, damit nie ein kaputter Zustand gespeichert wird
    const { meta: neu } = pruefeMeta({ ...meta, ...patch });
    store.put(neu, META_SCHLUESSEL);
    await ende;
  }

  schliesse(): void {
    this.db.close();
  }

  static loesche(userId: string): Promise<void> {
    return new Promise((ok, fehler) => {
      const a = indexedDB.deleteDatabase(dbName(userId));
      a.onsuccess = () => ok();
      a.onerror = () => fehler(a.error);
      // onblocked: offene Verbindungen schließen sich über onversionchange, danach folgt onsuccess
    });
  }
}
