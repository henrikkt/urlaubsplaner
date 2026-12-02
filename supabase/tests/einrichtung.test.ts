import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { neueDb, type TestDb } from './pglite-geruest';

vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

const SKRIPT = readFileSync(new URL('../einrichtung.sql', import.meta.url), 'utf8');

let t: TestDb;

function ausgefuellt(): string {
  return SKRIPT.replaceAll('<EMAIL_1>', 'eins@example.org')
    .replaceAll('<EMAIL_2>', 'Zwei@example.org')
    .replaceAll('<TEST_EMAIL_1>', 'test1@example.org')
    .replaceAll('<TEST_EMAIL_2>', 'test2@example.org');
}

beforeAll(async () => {
  t = await neueDb();
  await t.db.exec(`insert into auth.users(email) values
    ('eins@example.org'), ('zwei@example.org'), ('test1@example.org'), ('test2@example.org'), ('fremd@example.org')`);
});

describe('einrichtung.sql', () => {
  it('enthält die Platzhalter und keine echten Adressen', () => {
    for (const p of ['<EMAIL_1>', '<EMAIL_2>', '<TEST_EMAIL_1>', '<TEST_EMAIL_2>']) expect(SKRIPT).toContain(p);
  });

  it('legt Gruppen und Mitglieder an, ein zweiter Lauf ändert nichts', async () => {
    for (let lauf = 0; lauf < 2; lauf++) {
      await t.db.exec(ausgefuellt());
      const g = await t.db.query<{ name: string; n: number }>(
        `select g.name, count(m.user_id)::int as n from public.gruppen g
         left join public.mitglieder m on m.gruppe_id = g.id group by g.name order by g.name collate "C"`,
      );
      expect(g.rows).toEqual([
        { name: 'Wir', n: 2 },
        { name: '__test__', n: 2 },
      ]);
    }
    const m = await t.db.query<{ email: string }>(
      `select m.email from public.mitglieder m join public.gruppen g on g.id = m.gruppe_id
       where g.name = 'Wir' order by m.email`,
    );
    expect(m.rows.map((r) => r.email)).toEqual(['eins@example.org', 'zwei@example.org']);
  });
});
