import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { eintragsSchluessel } from './eintraege';
import { LokaleSyncDb } from './lokaleDb';
import type { Schreibung } from './zusammenfuehren';

const hlc = (ms: number) => `${String(ms).padStart(13, '0')}:0000:abcd1234`;
let zaehler = 0;
const neueUser = () => `user-${++zaehler}`;

const schreibung = (id: string, name: string, ms: number): Schreibung => ({
  gruppe_id: 'g1',
  plan_id: 'plan-1',
  typ: 'person',
  id,
  daten: { name },
  zeiten: { name: hlc(ms) },
  geloescht: null,
});

/** Schreibt einen rohen Meta-Satz direkt in die Datenbank (für kaputte Zustände) */
function schreibeRohMeta(userId: string, meta: unknown): Promise<void> {
  return new Promise((ok, fehler) => {
    const anfrage = indexedDB.open(`urlaubsplaner-sync-${userId}`);
    anfrage.onsuccess = () => {
      const db = anfrage.result;
      const tx = db.transaction('meta', 'readwrite');
      tx.objectStore('meta').put(meta, 'meta');
      tx.oncomplete = () => {
        db.close();
        ok();
      };
      tx.onerror = () => fehler(tx.error);
    };
    anfrage.onerror = () => fehler(anfrage.error);
  });
}

const rohMeta = (geraet: string, hlcZustand: unknown, merkpunkt = 0) => ({
  geraet,
  hlc: hlcZustand,
  merkpunkt,
  gruppeId: null,
  aktiverPlanId: null,
  ansicht: {},
  letzterAbgleich: null,
});

describe('LokaleSyncDb', () => {
  it('wendet Schreibungen an und liefert die Einträge', async () => {
    const db = await LokaleSyncDb.oeffne(neueUser());
    await db.wendeAn([schreibung('p1', 'Alex', 1), schreibung('p2', 'Sam', 2)], false);
    const e = await db.alleEintraege();
    expect(e.map(eintragsSchluessel).sort()).toEqual(['plan-1|person|p1', 'plan-1|person|p2']);
    expect(await db.ausgang()).toEqual([]);
    db.schliesse();
  });

  it('führt mit vorhandenen Einträgen zusammen (späterer Zeitstempel gewinnt)', async () => {
    const db = await LokaleSyncDb.oeffne(neueUser());
    await db.wendeAn([schreibung('p1', 'Alex', 5)], false);
    await db.wendeAn([schreibung('p1', 'Alt', 3)], false);
    expect((await db.alleEintraege())[0].daten.name).toBe('Alex');
    db.schliesse();
  });

  it('legt Schreibungen in den Ausgang, wenn gewünscht', async () => {
    const db = await LokaleSyncDb.oeffne(neueUser());
    await db.wendeAn([schreibung('p1', 'Alex', 1), schreibung('p2', 'Sam', 2)], true);
    const a = await db.ausgang();
    expect(a).toHaveLength(2);
    expect(a[0].nr).toBeTypeOf('number');
    expect(a[0].schreibung.id).toBe('p1');
    db.schliesse();
  });

  it('wendeAn ist atomar: ein Fehler mitten drin ändert weder Einträge noch Ausgang', async () => {
    const db = await LokaleSyncDb.oeffne(neueUser());
    await db.wendeAn([schreibung('p1', 'Alex', 1)], true);
    const kaputt = { ...schreibung('p3', 'Kaputt', 3), zeiten: null } as unknown as Schreibung;
    await expect(db.wendeAn([schreibung('p2', 'Sam', 2), kaputt], true)).rejects.toThrow();
    expect((await db.alleEintraege()).map((e) => e.id)).toEqual(['p1']);
    expect(await db.ausgang()).toHaveLength(1);
    // danach funktioniert die Datenbank weiter
    await db.wendeAn([schreibung('p2', 'Sam', 2)], true);
    expect(await db.alleEintraege()).toHaveLength(2);
    db.schliesse();
  });

  it('ausgang ueberlebt neues Oeffnen', async () => {
    const user = neueUser();
    const db = await LokaleSyncDb.oeffne(user);
    await db.wendeAn([schreibung('p1', 'Alex', 1)], true);
    db.schliesse();
    const neu = await LokaleSyncDb.oeffne(user);
    expect((await neu.ausgang()).map((a) => a.schreibung.id)).toEqual(['p1']);
    expect(await neu.alleEintraege()).toHaveLength(1);
    neu.schliesse();
  });

  it('entfernt Ausgangseinträge und markiert abgelehnte', async () => {
    const db = await LokaleSyncDb.oeffne(neueUser());
    await db.wendeAn([schreibung('p1', 'Alex', 1), schreibung('p2', 'Sam', 2)], true);
    const [a, b] = await db.ausgang();
    await db.markiereAbgelehnt(b.nr!, 'Nicht erlaubt');
    expect((await db.ausgang())[1].abgelehnt).toBe('Nicht erlaubt');
    await db.entferneAusAusgang([a.nr!]);
    const rest = await db.ausgang();
    expect(rest).toHaveLength(1);
    expect(rest[0].nr).toBe(b.nr);
    db.schliesse();
  });

  it('meta speichert uebernahmeAngeboten nur als true', async () => {
    const db = await LokaleSyncDb.oeffne('uebernahme-meta');
    expect((await db.meta()).uebernahmeAngeboten).toBeUndefined();
    await db.setzeMeta({ uebernahmeAngeboten: true });
    expect((await db.meta()).uebernahmeAngeboten).toBe(true);
    await db.setzeMeta({ uebernahmeAngeboten: 'ja' as unknown as true });
    expect((await db.meta()).uebernahmeAngeboten).toBeUndefined();
    db.schliesse();
  });

  it('meta speichert letztesBackup und verwirft einen ungültigen Wert', async () => {
    const db = await LokaleSyncDb.oeffne(neueUser());
    expect((await db.meta()).letztesBackup).toBeUndefined();
    await db.setzeMeta({ letztesBackup: '2027-01-15T12:00:00.000Z' });
    expect((await db.meta()).letztesBackup).toBe('2027-01-15T12:00:00.000Z');
    await db.setzeMeta({ letztesBackup: 'kein Datum' });
    expect((await db.meta()).letztesBackup).toBeUndefined();
    db.schliesse();
  });

  it('meta liefert beim ersten Mal einen frischen Zustand und behält die Geräte-ID', async () => {
    const user = neueUser();
    const db = await LokaleSyncDb.oeffne(user);
    const m = await db.meta();
    expect(m.geraet).toMatch(/^[a-z0-9]{8}$/);
    expect(m.hlc).toEqual({ ms: 0, zaehler: 0, geraet: m.geraet });
    expect(m).toMatchObject({ merkpunkt: 0, gruppeId: null, aktiverPlanId: null, ansicht: {}, letzterAbgleich: null });
    expect((await db.meta()).geraet).toBe(m.geraet);
    db.schliesse();
    const neu = await LokaleSyncDb.oeffne(user);
    expect((await neu.meta()).geraet).toBe(m.geraet);
    neu.schliesse();
  });

  it('setzeMeta ändert nur die genannten Felder', async () => {
    const user = neueUser();
    const db = await LokaleSyncDb.oeffne(user);
    const m = await db.meta();
    await db.setzeMeta({ merkpunkt: 7, gruppeId: 'g1', ansicht: { 'plan-1': { aktiveVariante: 'v2' } } });
    db.schliesse();
    const neu = await LokaleSyncDb.oeffne(user);
    const n = await neu.meta();
    expect(n).toMatchObject({ geraet: m.geraet, merkpunkt: 7, gruppeId: 'g1', ansicht: { 'plan-1': { aktiveVariante: 'v2' } } });
    neu.schliesse();
  });

  it('setzt eine kaputte Uhr zurück und behält die gültige Geräte-ID', async () => {
    const user = neueUser();
    (await LokaleSyncDb.oeffne(user)).schliesse();
    await schreibeRohMeta(user, rohMeta('abcd1234', { ms: -5, zaehler: 1.5, geraet: 'abcd1234' }, 4));
    const db = await LokaleSyncDb.oeffne(user);
    const m = await db.meta();
    expect(m.hlc).toEqual({ ms: 0, zaehler: 0, geraet: 'abcd1234' });
    expect(m.geraet).toBe('abcd1234');
    expect(m.merkpunkt).toBe(4);
    db.schliesse();
  });

  it('setzt eine Uhr mit zu großem Zähler oder fremder Geräte-ID zurück', async () => {
    const user = neueUser();
    (await LokaleSyncDb.oeffne(user)).schliesse();
    await schreibeRohMeta(user, rohMeta('abcd1234', { ms: 5, zaehler: 10_000, geraet: 'abcd1234' }));
    const db = await LokaleSyncDb.oeffne(user);
    expect((await db.meta()).hlc).toEqual({ ms: 0, zaehler: 0, geraet: 'abcd1234' });
    await db.setzeMeta({ hlc: { ms: 5, zaehler: 1, geraet: 'zzzzzzzz' } });
    expect((await db.meta()).hlc).toEqual({ ms: 0, zaehler: 0, geraet: 'abcd1234' });
    db.schliesse();
  });

  it('vergibt eine neue Geräte-ID, wenn die gespeicherte ungültig ist', async () => {
    const user = neueUser();
    (await LokaleSyncDb.oeffne(user)).schliesse();
    await schreibeRohMeta(user, rohMeta('KAPUTT!', { ms: 5, zaehler: 0, geraet: 'KAPUTT!' }));
    const db = await LokaleSyncDb.oeffne(user);
    const m = await db.meta();
    expect(m.geraet).toMatch(/^[a-z0-9]{8}$/);
    expect(m.hlc).toEqual({ ms: 0, zaehler: 0, geraet: m.geraet });
    db.schliesse();
  });

  it('behält eine gültige Uhr', async () => {
    const db = await LokaleSyncDb.oeffne(neueUser());
    const m = await db.meta();
    await db.setzeMeta({ hlc: { ms: 1_700_000_000_000, zaehler: 3, geraet: m.geraet } });
    expect((await db.meta()).hlc).toEqual({ ms: 1_700_000_000_000, zaehler: 3, geraet: m.geraet });
    db.schliesse();
  });

  it('loesche entfernt die Datenbank', async () => {
    const user = neueUser();
    const db = await LokaleSyncDb.oeffne(user);
    await db.wendeAn([schreibung('p1', 'Alex', 1)], true);
    const geraet = (await db.meta()).geraet;
    db.schliesse();
    await LokaleSyncDb.loesche(user);
    const neu = await LokaleSyncDb.oeffne(user);
    expect(await neu.alleEintraege()).toEqual([]);
    expect(await neu.ausgang()).toEqual([]);
    expect((await neu.meta()).geraet).not.toBe(geraet);
    neu.schliesse();
  });

  it('loesche wartet nicht auf andere offene Verbindungen (anderer Tab)', async () => {
    const user = neueUser();
    const tabA = await LokaleSyncDb.oeffne(user);
    await tabA.wendeAn([schreibung('p1', 'Alex', 1)], true);
    await LokaleSyncDb.loesche(user); // tabA ist noch offen und gibt die DB frei
    const neu = await LokaleSyncDb.oeffne(user);
    expect(await neu.alleEintraege()).toEqual([]);
    neu.schliesse();
  });

  it('gleicher Schlüssel zweimal in einem Aufruf: die zweite Schreibung baut auf der ersten auf', async () => {
    const db = await LokaleSyncDb.oeffne(neueUser());
    await db.wendeAn([schreibung('p1', 'Alex', 2), schreibung('p1', 'Sam', 1)], true);
    const [e] = await db.alleEintraege();
    expect(e.daten.name).toBe('Alex');
    expect(await db.ausgang()).toHaveLength(2);
    db.schliesse();
  });

  it('markiereAbgelehnt mit unbekannter Nummer ändert nichts', async () => {
    const db = await LokaleSyncDb.oeffne(neueUser());
    await db.wendeAn([schreibung('p1', 'Alex', 1)], true);
    await db.markiereAbgelehnt(999, 'Grund');
    const ausgang = await db.ausgang();
    expect(ausgang).toHaveLength(1);
    expect(ausgang[0].abgelehnt).toBeUndefined();
    db.schliesse();
  });

  it('trennt zwei Nutzer voneinander', async () => {
    const a = await LokaleSyncDb.oeffne(neueUser());
    const b = await LokaleSyncDb.oeffne(neueUser());
    await a.wendeAn([schreibung('p1', 'Alex', 1)], true);
    expect(await b.alleEintraege()).toEqual([]);
    expect(await b.ausgang()).toEqual([]);
    a.schliesse();
    b.schliesse();
  });

  it('wendeAn legt Zeilen als abgelehnt ab und entfernt Ausgangszeilen in derselben Transaktion', async () => {
    const db = await LokaleSyncDb.oeffne(neueUser());
    await db.wendeAn([schreibung('p1', 'Alex', 1)], true);
    const [alt] = await db.ausgang();
    await db.wendeAn([schreibung('p2', 'Sam', 2), schreibung('p3', 'Kim', 3)], true, {
      abgelehnt: [undefined, 'ungültig: Test'],
      entferneNrs: [alt.nr as number],
    });
    const ausgang = await db.ausgang();
    expect(ausgang.map((z) => [z.schreibung.id, z.abgelehnt])).toEqual([
      ['p2', undefined],
      ['p3', 'ungültig: Test'],
    ]);
    db.schliesse();
  });

  it('ueberschreibeZeiten ersetzt nur Zeitstempel, die noch dem alten Stand entsprechen', async () => {
    const db = await LokaleSyncDb.oeffne(neueUser());
    const alt: Schreibung = {
      ...schreibung('p1', 'Alex', 9000),
      daten: { name: 'Alex', farbe: '#112233' },
      zeiten: { name: hlc(9000), farbe: hlc(9000) },
    };
    await db.wendeAn([alt], false);
    // Das Feld „farbe“ wurde inzwischen neuer überschrieben
    await db.wendeAn([{ ...schreibung('p1', 'x', 1), daten: { farbe: '#445566' }, zeiten: { farbe: hlc(9500) } }], false);
    const neu: Schreibung = { ...alt, zeiten: { name: hlc(100), farbe: hlc(100) } };
    await db.ueberschreibeZeiten([{ alt, neu }]);
    const [e] = await db.alleEintraege();
    expect(e.zeiten).toEqual({ name: hlc(100), farbe: hlc(9500) });
    expect(e.daten).toEqual({ name: 'Alex', farbe: '#445566' });
    db.schliesse();
  });

  it('meta führt serverVersatz mit Standard 0 und prüft ihn', async () => {
    const db = await LokaleSyncDb.oeffne(neueUser());
    expect((await db.meta()).serverVersatz).toBe(0);
    await db.setzeMeta({ serverVersatz: -7_200_000 });
    expect((await db.meta()).serverVersatz).toBe(-7_200_000);
    await db.setzeMeta({ serverVersatz: 1.5 });
    expect((await db.meta()).serverVersatz).toBe(0);
    db.schliesse();
  });
});
