// Prüfung gegen das echte Supabase-Projekt (zwei Motoren, Realtime). Läuft nur, wenn `.env.local`
// vorhanden und vollständig ist; in CI gibt es die Datei nicht, der Test wird dann übersprungen.
// Benutzt nur test1 und test2 und räumt die Gruppe `__test__` am Ende auf.
import 'fake-indexeddb/auto';
import { existsSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testplan } from '../test/testplan';
import { setzePlaeneZusammen } from './eintraege';
import { LokaleSyncDb } from './lokaleDb';
import { supabaseTransport } from './supabaseTransport';
import { SyncMotor } from './syncMotor';

const NAMEN = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_KEY', 'SYNC_TEST1_EMAIL', 'SYNC_TEST1_PASSWORT', 'SYNC_TEST2_EMAIL', 'SYNC_TEST2_PASSWORT'];
if (existsSync('.env.local')) process.loadEnvFile('.env.local');
const vorhanden = existsSync('.env.local') && NAMEN.every((n) => process.env[n]?.trim());
const env = (n: string) => (process.env[n] ?? '').trim();

async function anmelden(nr: 1 | 2): Promise<SupabaseClient> {
  const sb = createClient(env('VITE_SUPABASE_URL'), env('VITE_SUPABASE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await sb.auth.signInWithPassword({ email: env(`SYNC_TEST${nr}_EMAIL`), password: env(`SYNC_TEST${nr}_PASSWORT`) });
  if (error) throw new Error(`Anmeldung test${nr} fehlgeschlagen`);
  return sb;
}

async function gruppeVon(sb: SupabaseClient): Promise<string> {
  const { data, error } = await sb.rpc('meine_gruppe');
  const zeile = (data as { gruppe_id: string; name: string }[] | null)?.[0];
  if (error || !zeile || zeile.name !== '__test__') throw new Error('Testgruppe __test__ nicht gefunden');
  return zeile.gruppe_id;
}

async function warte(bedingung: () => Promise<boolean>, ms: number): Promise<boolean> {
  const ende = Date.now() + ms;
  while (Date.now() < ende) {
    if (await bedingung()) return true;
    await new Promise((ok) => setTimeout(ok, 250));
  }
  return false;
}

describe.skipIf(!vorhanden)('Supabase-Transport (echtes Projekt)', () => {
  let sb1: SupabaseClient | undefined;
  let sb2: SupabaseClient | undefined;
  const offen: (() => void)[] = [];

  beforeAll(async () => {
    sb1 = await anmelden(1);
    sb2 = await anmelden(2);
    await sb1.rpc('testgruppe_leeren');
  }, 30_000);

  afterAll(async () => {
    offen.forEach((f) => f());
    if (sb1) await sb1.rpc('testgruppe_leeren');
    await sb1?.removeAllChannels();
    await sb2?.removeAllChannels();
    await sb1?.auth.signOut();
    await sb2?.auth.signOut();
  }, 30_000);

  it('A ändert, B empfängt per Realtime innerhalb von 10 s', async () => {
    if (!sb1 || !sb2) throw new Error('nicht angemeldet');
    const gruppeId = await gruppeVon(sb1);
    expect(await gruppeVon(sb2)).toBe(gruppeId);
    const dbA = await LokaleSyncDb.oeffne(`remote-a-${Date.now()}`);
    const dbB = await LokaleSyncDb.oeffne(`remote-b-${Date.now()}`);
    const a = new SyncMotor({ db: dbA, transport: supabaseTransport(sb1), gruppeId });
    // Zählt die Hinweise von Realtime bei B (der erste kommt mit der Abo-Bestätigung)
    let hinweise = 0;
    const innen = supabaseTransport(sb2);
    const transportB = { ...innen, beiAenderung: (g: string, fn: () => void) => innen.beiAenderung(g, () => (hinweise++, fn())) };
    const b = new SyncMotor({ db: dbB, transport: transportB, gruppeId });
    offen.push(
      () => a.stop(),
      () => b.stop(),
      () => dbA.schliesse(),
      () => dbB.schliesse(),
    );
    a.start();
    b.start();
    expect(await warte(async () => hinweise >= 1, 10_000)).toBe(true); // Abo von B ist bestätigt
    const vorher = hinweise;
    await a.aendere(null, testplan());
    const angekommen = await warte(async () => setzePlaeneZusammen(await dbB.alleEintraege(), {}).plaene.length === 1, 10_000);
    expect(angekommen).toBe(true);
    // Realtime hat geliefert (nicht nur der Takt des Motors)
    expect(hinweise).toBeGreaterThan(vorher);
  }, 30_000);
});
