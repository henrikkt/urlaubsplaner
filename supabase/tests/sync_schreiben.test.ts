import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import faelle from '../../src/sync/zusammenfuehren-faelle.json';
import { neueDb, type TestDb } from './pglite-geruest';

vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

const U1 = '00000000-0000-4000-8000-0000000000a1';
const U2 = '00000000-0000-4000-8000-0000000000a2';
const FREMD = '00000000-0000-4000-8000-0000000000b1';
const G = '10000000-0000-4000-8000-00000000000a';
const GFREMD = '10000000-0000-4000-8000-00000000000b';

interface Antwort {
  serverzeit: number;
  abgelehnt: Array<{ index: number; grund: string }>;
  seq_max: number;
}

interface Zeile {
  plan_id: string;
  typ: string;
  id: string;
  daten: Record<string, unknown>;
  zeiten: Record<string, string>;
  geloescht: string | null;
  geaendert_von: string | null;
  seq: string | number;
}

let t: TestDb;

function hlc(ms: number, zaehler = 0): string {
  return `${String(ms).padStart(13, '0')}:${String(zaehler).padStart(4, '0')}:geraeta1`;
}

function schreibung(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    gruppe_id: G,
    plan_id: 'plan-alex-1',
    typ: 'block',
    id,
    daten: { name: 'Strandwoche' },
    zeiten: { name: hlc(1_700_000_000_001) },
    geloescht: null,
    ...extra,
  };
}

async function schreibe(user: string, aenderungen: unknown): Promise<Antwort> {
  const r = await t.als(user, (db) =>
    db.query<{ r: Antwort }>('select public.sync_schreiben($1::jsonb) as r', [JSON.stringify(aenderungen)]),
  );
  return r.rows[0].r;
}

async function zeile(id: string): Promise<Zeile | undefined> {
  const r = await t.db.query<Zeile>(
    `select plan_id, typ, id, daten, zeiten, geloescht, geaendert_von, seq from public.eintraege where id = $1`,
    [id],
  );
  return r.rows[0];
}

beforeAll(async () => {
  t = await neueDb();
  await t.db.exec(`
    insert into auth.users(id, email) values
      ('${U1}', 'u1@example.org'), ('${U2}', 'u2@example.org'), ('${FREMD}', 'fremd@example.org');
    insert into public.gruppen(id, name) values ('${G}', 'Wir'), ('${GFREMD}', 'Andere');
    insert into public.mitglieder(gruppe_id, user_id, email) values
      ('${G}', '${U1}', 'u1@example.org'), ('${G}', '${U2}', 'u2@example.org'),
      ('${GFREMD}', '${FREMD}', 'fremd@example.org');
  `);
});

beforeEach(async () => {
  await t.db.exec('delete from public.eintraege');
});

afterEach(async () => {
  await t.db.exec('reset role');
});

describe('gemeinsame Testfälle mit der TypeScript-Regel', () => {
  it.each(faelle.map((f) => [f.name, f] as const))('%s', async (_name, fall) => {
    if (fall.vorher) {
      const v = fall.vorher;
      await t.db.query(
        `insert into public.eintraege(gruppe_id, plan_id, typ, id, daten, zeiten, geloescht)
         values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)`,
        [G, v.plan_id, v.typ, v.id, JSON.stringify(v.daten), JSON.stringify(v.zeiten), v.geloescht],
      );
    }
    const antwort = await schreibe(U1, [{ ...fall.schreibung, gruppe_id: G }]);
    expect(antwort.abgelehnt).toEqual([]);
    const z = await zeile(fall.schreibung.id);
    expect(z).toBeDefined();
    expect(z?.daten).toEqual(fall.nachher.daten);
    expect(z?.zeiten).toEqual(fall.nachher.zeiten);
    expect(z?.geloescht).toEqual(fall.nachher.geloescht);
    expect(z?.plan_id).toBe(fall.nachher.plan_id);
    expect(z?.typ).toBe(fall.nachher.typ);
  });
});

describe('seq, geaendert_von und Antwort', () => {
  it('seq steigt, seq_max nennt den höchsten vergebenen Wert', async () => {
    const a1 = await schreibe(U1, [schreibung('e1'), schreibung('e2')]);
    const e1 = await zeile('e1');
    const e2 = await zeile('e2');
    expect(Number(e2?.seq)).toBeGreaterThan(Number(e1?.seq));
    expect(a1.seq_max).toBe(Number(e2?.seq));
    expect(Math.abs(a1.serverzeit - Date.now())).toBeLessThan(60_000);

    const a2 = await schreibe(U1, [schreibung('e1', { daten: { name: 'neu' }, zeiten: { name: hlc(1_700_000_000_005) } })]);
    expect(a2.seq_max).toBeGreaterThan(a1.seq_max);
    expect(Number((await zeile('e1'))?.seq)).toBe(a2.seq_max);
  });

  it('geaendert_von ist der Aufrufer, und nur bei echter Änderung', async () => {
    await schreibe(U1, [schreibung('e1')]);
    const vorher = await zeile('e1');
    expect(vorher?.geaendert_von).toBe(U1);

    // gleicher Inhalt von U2: nichts ändert sich, seq und geaendert_von bleiben, seq_max ist 0
    const gleich = await schreibe(U2, [schreibung('e1')]);
    expect(gleich.seq_max).toBe(0);
    expect(gleich.abgelehnt).toEqual([]);
    const nachGleich = await zeile('e1');
    expect(nachGleich?.geaendert_von).toBe(U1);
    expect(nachGleich?.seq).toEqual(vorher?.seq);

    // echte Änderung von U2
    const neu = await schreibe(U2, [schreibung('e1', { daten: { name: 'Neu' }, zeiten: { name: hlc(1_700_000_000_009) } })]);
    expect(neu.seq_max).toBeGreaterThan(0);
    const nachNeu = await zeile('e1');
    expect(nachNeu?.geaendert_von).toBe(U2);
    expect(Number(nachNeu?.seq)).toBe(neu.seq_max);
  });

  it('eine ältere Schreibung ändert nichts (kein neues seq)', async () => {
    await schreibe(U1, [schreibung('e1', { zeiten: { name: hlc(1_700_000_000_009) } })]);
    const vorher = await zeile('e1');
    const a = await schreibe(U2, [schreibung('e1', { daten: { name: 'alt' }, zeiten: { name: hlc(1_700_000_000_002) } })]);
    expect(a.seq_max).toBe(0);
    expect(await zeile('e1')).toEqual(vorher);
  });

  it('leere Liste ist erlaubt', async () => {
    const a = await schreibe(U1, []);
    expect(a.abgelehnt).toEqual([]);
    expect(a.seq_max).toBe(0);
  });
});

describe('Grenzen und Fehler', () => {
  it('501 Elemente: Fehler, nichts geschrieben', async () => {
    const viele = Array.from({ length: 501 }, (_, i) => schreibung(`x${i}`));
    await expect(schreibe(U1, viele)).rejects.toThrow(/500/);
    expect((await t.db.query('select 1 from public.eintraege')).rows).toHaveLength(0);
  });

  it('500 Elemente gehen durch', async () => {
    const viele = Array.from({ length: 500 }, (_, i) => schreibung(`x${i}`));
    const a = await schreibe(U1, viele);
    expect(a.abgelehnt).toEqual([]);
    expect((await t.db.query('select 1 from public.eintraege')).rows).toHaveLength(500);
  });

  it('kein Array: Fehler', async () => {
    await expect(schreibe(U1, { a: 1 })).rejects.toThrow(/Liste/);
    await expect(schreibe(U1, null)).rejects.toThrow(/Liste/);
  });

  it('ohne Anmeldung: Fehler', async () => {
    await expect(schreibe('', [])).rejects.toThrow();
  });

  it('Zeitstempel 25 h in der Zukunft: abgelehnt, die anderen Elemente werden geschrieben', async () => {
    const zukunft = hlc(Date.now() + 25 * 3_600_000);
    const a = await schreibe(U1, [
      schreibung('gut1'),
      schreibung('zukunft', { zeiten: { name: zukunft } }),
      schreibung('zukunft-loeschung', { geloescht: zukunft }),
      schreibung('gut2'),
    ]);
    expect(a.abgelehnt.map((x) => x.index)).toEqual([1, 2]);
    expect(a.abgelehnt[0].grund).toMatch(/Zukunft/);
    expect(await zeile('zukunft')).toBeUndefined();
    expect(await zeile('zukunft-loeschung')).toBeUndefined();
    expect(await zeile('gut1')).toBeDefined();
    expect(await zeile('gut2')).toBeDefined();
  });

  it('Zeitstempel 23 h in der Zukunft ist erlaubt', async () => {
    const a = await schreibe(U1, [schreibung('ok', { zeiten: { name: hlc(Date.now() + 23 * 3_600_000) } })]);
    expect(a.abgelehnt).toEqual([]);
  });

  const ungueltig: Array<[string, Record<string, unknown>, RegExp]> = [
    ['unbekannter typ', { typ: 'hund' }, /Typ/],
    ['leere plan_id', { plan_id: '' }, /plan_id/],
    ['zu lange id', { id: 'x'.repeat(101) }, /id/],
    ['plan_id keine Zeichenkette', { plan_id: 5 }, /plan_id/],
    ['daten ist eine Liste', { daten: [1] }, /daten/],
    ['zeiten fehlt', { zeiten: undefined }, /zeiten/],
    ['kaputter Zeitstempel', { zeiten: { name: 'gestern' } }, /Zeitstempel/],
    ['Zeitstempel keine Zeichenkette', { zeiten: { name: 5 } }, /Zeitstempel/],
    ['kaputte Löschmarke', { geloescht: 'heute' }, /Zeitstempel/],
    ['Löschmarke keine Zeichenkette', { geloescht: 7 }, /Zeitstempel/],
    ['fremde Gruppe', { gruppe_id: GFREMD }, /Mitglied/],
    ['gruppe_id kein UUID', { gruppe_id: 'gruppe-1' }, /Mitglied/],
    ['zu groß', { daten: { name: 'x'.repeat(17000) } }, /Größe|groß/],
  ];
  it.each(ungueltig)('lehnt ab: %s', async (_name, extra, muster) => {
    const a = await schreibe(U1, [schreibung('ungueltig', extra), schreibung('gueltig')]);
    expect(a.abgelehnt).toHaveLength(1);
    expect(a.abgelehnt[0].index).toBe(0);
    expect(a.abgelehnt[0].grund).toMatch(muster);
    expect(await zeile('ungueltig')).toBeUndefined();
    expect(await zeile('gueltig')).toBeDefined();
  });

  it('Element, das kein Objekt ist, wird abgelehnt', async () => {
    const a = await schreibe(U1, [5, null, schreibung('gueltig')]);
    expect(a.abgelehnt.map((x) => x.index)).toEqual([0, 1]);
    expect(await zeile('gueltig')).toBeDefined();
  });

  it('zu große zusammengeführte Zeile wird abgelehnt, die bestehende bleibt', async () => {
    await schreibe(U1, [schreibung('e1', { daten: { a: 'x'.repeat(9000) }, zeiten: { a: hlc(1_700_000_000_001) } })]);
    const a = await schreibe(U1, [
      schreibung('e1', { daten: { b: 'y'.repeat(9000) }, zeiten: { b: hlc(1_700_000_000_002) } }),
    ]);
    expect(a.abgelehnt).toHaveLength(1);
    expect(Object.keys((await zeile('e1'))?.daten ?? {})).toEqual(['a']);
  });
});
