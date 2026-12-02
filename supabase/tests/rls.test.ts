import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { neueDb, type TestDb } from './pglite-geruest';

vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

const A1 = '00000000-0000-4000-8000-0000000000a1';
const A2 = '00000000-0000-4000-8000-0000000000a2';
const B1 = '00000000-0000-4000-8000-0000000000b1';
const C = '00000000-0000-4000-8000-0000000000c1';
const D1 = '00000000-0000-4000-8000-0000000000d1';
const D2 = '00000000-0000-4000-8000-0000000000d2';
const T1 = '00000000-0000-4000-8000-0000000000e1';
const GA = '10000000-0000-4000-8000-00000000000a';
const GB = '10000000-0000-4000-8000-00000000000b';
const GD = '10000000-0000-4000-8000-00000000000d';
const GT = '10000000-0000-4000-8000-00000000000e';
const HLC = '1700000000001:0000:geraeta1';

let t: TestDb;

async function anzahl(sql: string): Promise<number> {
  const r = await t.db.query<{ n: number }>(`select count(*)::int as n from (${sql}) q`);
  return r.rows[0].n;
}

function eintrag(gruppe: string, id: string): string {
  return `insert into public.eintraege(gruppe_id, plan_id, typ, id, daten, zeiten)
    values ('${gruppe}', 'plan-1', 'block', '${id}', '{"name":"x"}', '{"name":"${HLC}"}')`;
}

beforeAll(async () => {
  t = await neueDb();
  await t.db.exec(`
    insert into auth.users(id, email) values
      ('${A1}', 'a1@example.org'), ('${A2}', 'a2@example.org'), ('${B1}', 'b1@example.org'),
      ('${C}', 'c@example.org'), ('${D1}', 'd1@example.org'), ('${D2}', 'd2@example.org'),
      ('${T1}', 't1@example.org');
    insert into public.gruppen(id, name) values
      ('${GA}', 'Wir'), ('${GB}', 'Andere'), ('${GD}', 'Doppelt'), ('${GT}', '__test__');
    insert into public.mitglieder(gruppe_id, user_id, email) values
      ('${GA}', '${A1}', 'a1@example.org'), ('${GA}', '${A2}', 'a2@example.org'),
      ('${GB}', '${B1}', 'b1@example.org'),
      ('${GD}', '${D1}', 'd1@example.org'), ('${GD}', '${D2}', 'd2@example.org'),
      ('${GT}', '${T1}', 't1@example.org'), ('${GT}', '${A1}', 'a1@example.org');
    ${eintrag(GA, 'a-1')}; ${eintrag(GA, 'a-2')}; ${eintrag(GB, 'b-1')};
    ${eintrag(GD, 'd-1')}; ${eintrag(GT, 't-1')};
  `);
});

afterEach(async () => {
  await t.db.exec('reset role');
});

describe('anon', () => {
  it.each(['gruppen', 'mitglieder', 'eintraege'])('darf %s nicht lesen', async (tabelle) => {
    await expect(t.als('anon', (db) => db.query(`select * from public.${tabelle}`))).rejects.toThrow(
      /permission denied/,
    );
  });

  it('darf sync_schreiben, meine_gruppe und die übrigen Funktionen nicht aufrufen', async () => {
    const aufrufe = [
      `select public.sync_schreiben('[]'::jsonb)`,
      `select * from public.meine_gruppe()`,
      `select public.konto_loeschen()`,
      `select public.testgruppe_leeren()`,
      `select public.ist_mitglied('${GA}')`,
    ];
    for (const sql of aufrufe) {
      await expect(t.als('anon', (db) => db.query(sql))).rejects.toThrow(/permission denied/);
    }
  });

  it('darf ping() aufrufen', async () => {
    const r = await t.als('anon', (db) => db.query<{ ping: string | number }>('select public.ping() as ping'));
    expect(Math.abs(Number(r.rows[0].ping) - Date.now())).toBeLessThan(60_000);
  });
});

describe('authenticated', () => {
  it('Nutzer ohne Gruppe sieht keine Zeilen', async () => {
    await t.als(C, async (db) => {
      for (const tabelle of ['gruppen', 'mitglieder', 'eintraege']) {
        const r = await db.query<{ n: number }>(`select count(*)::int as n from public.${tabelle}`);
        expect(r.rows[0].n).toBe(0);
      }
      expect((await db.query('select * from public.meine_gruppe()')).rows).toHaveLength(0);
    });
  });

  it('Mitglied der Gruppe B sieht nur Gruppe B, Mitglied der Gruppe A nichts aus B', async () => {
    await t.als(B1, async (db) => {
      const r = await db.query<{ id: string }>('select id from public.eintraege order by id');
      expect(r.rows.map((z) => z.id)).toEqual(['b-1']);
    });
    await t.als(A1, async (db) => {
      const e = await db.query(`select 1 from public.eintraege where gruppe_id = '${GB}'`);
      expect(e.rows).toHaveLength(0);
      const g = await db.query<{ id: string }>('select id from public.gruppen order by id');
      expect(g.rows.map((z) => z.id)).toEqual([GA, GT]);
      const m = await db.query(`select 1 from public.mitglieder where gruppe_id = '${GB}'`);
      expect(m.rows).toHaveLength(0);
    });
  });

  const direkt = [
    `insert into public.eintraege(gruppe_id, plan_id, typ, id, daten, zeiten, seq) values ('${GA}','p','block','x','{}','{}',1)`,
    `update public.eintraege set daten = '{}'`,
    `delete from public.eintraege`,
    `insert into public.mitglieder(gruppe_id, user_id, email) values ('${GA}', '${C}', 'c@example.org')`,
    `update public.mitglieder set rolle = 'chef'`,
    `delete from public.mitglieder`,
    `insert into public.gruppen(name) values ('Neu')`,
    `update public.gruppen set name = 'Neu'`,
    `delete from public.gruppen`,
    `select nextval('public.eintraege_seq')`,
  ];
  it.each(direkt)('direktes Schreiben scheitert: %s', async (sql) => {
    await expect(t.als(A1, (db) => db.query(sql))).rejects.toThrow(/permission denied/);
  });

  it('sync_schreiben mit fremder gruppe_id: abgelehnt, nichts geschrieben', async () => {
    const vorher = await anzahl('select 1 from public.eintraege');
    const r = await t.als(A1, (db) =>
      db.query<{ r: { abgelehnt: Array<{ index: number; grund: string }>; seq_max: number } }>(
        `select public.sync_schreiben($1::jsonb) as r`,
        [
          JSON.stringify([
            { gruppe_id: GB, plan_id: 'p', typ: 'block', id: 'eindringling', daten: { name: 'x' }, zeiten: { name: HLC }, geloescht: null },
          ]),
        ],
      ),
    );
    expect(r.rows[0].r.abgelehnt).toHaveLength(1);
    expect(r.rows[0].r.abgelehnt[0].index).toBe(0);
    expect(r.rows[0].r.seq_max).toBe(0);
    expect(await anzahl('select 1 from public.eintraege')).toBe(vorher);
  });

  it('sync_schreiben ohne Anmeldung (kein sub) wirft einen Fehler', async () => {
    await t.db.exec('set role authenticated');
    await expect(t.db.query(`select public.sync_schreiben('[]'::jsonb)`)).rejects.toThrow(/angemeldet/);
  });

  it('meine_gruppe liefert die eigene Gruppe mit den Mitgliedern', async () => {
    const r = await t.als(A2, (db) =>
      db.query<{ gruppe_id: string; name: string; mitglieder: Array<{ user_id: string; email: string }> }>(
        'select * from public.meine_gruppe()',
      ),
    );
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].gruppe_id).toBe(GA);
    expect(r.rows[0].name).toBe('Wir');
    expect(r.rows[0].mitglieder.map((m) => m.user_id).sort()).toEqual([A1, A2]);
    expect(r.rows[0].mitglieder.find((m) => m.user_id === A2)?.email).toBe('a2@example.org');
  });
});

describe('testgruppe_leeren', () => {
  it('in der Gruppe "Wir" ein Fehler, nichts gelöscht', async () => {
    await expect(t.als(A2, (db) => db.query('select public.testgruppe_leeren()'))).rejects.toThrow(/Testgruppe/);
    expect(await anzahl(`select 1 from public.eintraege where gruppe_id = '${GA}'`)).toBe(2);
  });

  it('leert nur die Einträge der Gruppe __test__', async () => {
    await t.als(T1, (db) => db.query('select public.testgruppe_leeren()'));
    expect(await anzahl(`select 1 from public.eintraege where gruppe_id = '${GT}'`)).toBe(0);
    expect(await anzahl(`select 1 from public.eintraege where gruppe_id <> '${GT}'`)).toBe(4);
    expect(await anzahl(`select 1 from public.gruppen where id = '${GT}'`)).toBe(1);
  });
});

describe('konto_loeschen', () => {
  it('beim vorletzten Mitglied bleiben Gruppe und Einträge stehen', async () => {
    await t.als(D2, (db) => db.query('select public.konto_loeschen()'));
    expect(await anzahl(`select 1 from auth.users where id = '${D2}'`)).toBe(0);
    expect(await anzahl(`select 1 from public.mitglieder where gruppe_id = '${GD}'`)).toBe(1);
    expect(await anzahl(`select 1 from public.gruppen where id = '${GD}'`)).toBe(1);
    expect(await anzahl(`select 1 from public.eintraege where gruppe_id = '${GD}'`)).toBe(1);
  });

  it('beim letzten Mitglied verschwinden Gruppe und Einträge', async () => {
    await t.als(D1, (db) => db.query('select public.konto_loeschen()'));
    expect(await anzahl(`select 1 from auth.users where id = '${D1}'`)).toBe(0);
    expect(await anzahl(`select 1 from public.gruppen where id = '${GD}'`)).toBe(0);
    expect(await anzahl(`select 1 from public.eintraege where gruppe_id = '${GD}'`)).toBe(0);
    expect(await anzahl(`select 1 from public.gruppen where id = '${GA}'`)).toBe(1);
  });
});

describe('backup_leser', () => {
  it('sieht alle Zeilen aller Gruppen', async () => {
    await t.als('backup_leser', async (db) => {
      const g = await db.query<{ n: number }>('select count(*)::int as n from public.gruppen');
      const m = await db.query<{ n: number }>('select count(*)::int as n from public.mitglieder');
      const e = await db.query<{ n: number }>('select count(*)::int as n from public.eintraege');
      expect(g.rows[0].n).toBe(3);
      expect(m.rows[0].n).toBe(5);
      expect(e.rows[0].n).toBe(3);
    });
  });

  it('kann nicht schreiben und keine Funktionen aufrufen', async () => {
    await expect(t.als('backup_leser', (db) => db.query('delete from public.eintraege'))).rejects.toThrow(
      /permission denied/,
    );
    await expect(t.als('backup_leser', (db) => db.query(eintrag(GA, 'x')))).rejects.toThrow(/permission denied/);
    await expect(
      t.als('backup_leser', (db) => db.query(`select public.sync_schreiben('[]'::jsonb)`)),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('Realtime', () => {
  it('eintraege steht in der Publication supabase_realtime', async () => {
    expect(
      await anzahl(`select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'eintraege'`),
    ).toBe(1);
  });
});
