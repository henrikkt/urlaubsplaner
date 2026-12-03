// Gerüst für die SQL-Tests: bildet die Teile von Supabase nach, die in PGlite fehlen
// (Rollen, Schema auth, auth.uid(), Standardrechte, Publication) und lädt dann
// die Migration unverändert.

import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

export type Akteur = string | 'anon';

export interface TestDb {
  db: PGlite;
  /** Führt `fn` mit der Rolle (und bei Nutzern mit der Nutzer-ID im JWT) aus und setzt danach alles zurück. */
  als<T>(akteur: Akteur, fn: (db: PGlite) => Promise<T>): Promise<T>;
}

/** Wie Supabase: Rollen, auth.uid() aus dem JWT-Claim, Standardrechte für anon/authenticated, Publication. */
const SUPABASE_GERUEST = `
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
create publication supabase_realtime;
`;

const MIGRATIONEN = ['0001_grundlage.sql', '0002_ohne_backup_leser.sql'].map(
  (name) => new URL('../migrations/' + name, import.meta.url),
);

export async function neueDb(): Promise<TestDb> {
  const db = new PGlite();
  await db.exec(SUPABASE_GERUEST);
  for (const migration of MIGRATIONEN) await db.exec(readFileSync(migration, 'utf8'));

  async function als<T>(akteur: Akteur, fn: (db: PGlite) => Promise<T>): Promise<T> {
    const rolle = akteur === 'anon' ? akteur : 'authenticated';
    const sub = rolle === 'authenticated' ? akteur : '';
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [sub]);
    await db.exec(`set role ${rolle}`);
    try {
      return await fn(db);
    } finally {
      await db.exec('reset role');
      await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
    }
  }

  return { db, als };
}
