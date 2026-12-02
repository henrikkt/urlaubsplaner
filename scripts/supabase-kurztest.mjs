// Kurztest gegen das echte Supabase-Projekt (siehe docs/supabase-einrichtung.md).
// Liest .env.local, gibt je Prüfung OK / FEHLER / ÜBERSPRUNGEN aus und nie Adressen, Schlüssel oder Kennwörter.
// Exit 0 = alles in Ordnung, 1 = mindestens ein FEHLER, 2 = .env.local oder Variablen fehlen.
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const NAMEN = [
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_KEY',
  'SYNC_TEST1_EMAIL',
  'SYNC_TEST1_PASSWORT',
  'SYNC_TEST2_EMAIL',
  'SYNC_TEST2_PASSWORT',
  'SYNC_TEST3_EMAIL',
  'SYNC_TEST3_PASSWORT',
];
const HINWEIS = 'Anleitung: docs/supabase-einrichtung.md';

if (!existsSync('.env.local')) {
  console.error(`Die Datei .env.local fehlt. Lege sie aus .env.example an und fülle sie aus. ${HINWEIS}`);
  process.exit(2);
}
process.loadEnvFile('.env.local');
const fehlend = NAMEN.filter((n) => !process.env[n]?.trim());
if (fehlend.length > 0) {
  console.error(`In .env.local fehlen Werte für: ${fehlend.join(', ')}. ${HINWEIS}`);
  process.exit(2);
}
const env = (n) => process.env[n].trim();

let fehler = 0;
function melde(kennung, text, status, detail = '') {
  if (status === 'FEHLER') fehler += 1;
  console.log(`${status.padEnd(13)} (${kennung}) ${text}${detail ? ` - ${detail}` : ''}`);
}
async function pruefe(kennung, text, fn) {
  try {
    const r = await fn();
    if (r === 'ÜBERSPRUNGEN') return;
    melde(kennung, text, 'OK');
  } catch (e) {
    melde(kennung, text, 'FEHLER', e instanceof Error ? e.message : String(e));
  }
}
function erwarte(bedingung, meldung) {
  if (!bedingung) throw new Error(meldung);
}

function neuerClient() {
  return createClient(env('VITE_SUPABASE_URL'), env('VITE_SUPABASE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
async function anmelden(nr) {
  const c = neuerClient();
  const { error } = await c.auth.signInWithPassword({
    email: env(`SYNC_TEST${nr}_EMAIL`),
    password: env(`SYNC_TEST${nr}_PASSWORT`),
  });
  return { c, error };
}
function hlc() {
  const kennung = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  return `${String(Date.now()).padStart(13, '0')}:0000:${kennung}`;
}

const anon = neuerClient();
const { c: c1, error: e1 } = await anmelden(1);
const { c: c2, error: e2 } = await anmelden(2);
const { c: c3, error: e3 } = await anmelden(3);
let gruppeId = null;

await pruefe('a', 'ping antwortet', async () => {
  const { data, error } = await anon.rpc('ping');
  erwarte(!error, error?.message);
  erwarte(typeof data === 'number' && data > 1_600_000_000_000, 'unerwartete Antwort');
});

await pruefe('b', 'ohne Login: eintraege leer, sync_schreiben und meine_gruppe scheitern', async () => {
  const sel = await anon.from('eintraege').select('id');
  erwarte(sel.error || (sel.data ?? []).length === 0, 'eintraege liefert Zeilen ohne Login');
  const sync = await anon.rpc('sync_schreiben', { aenderungen: [] });
  erwarte(sync.error, 'sync_schreiben klappt ohne Login');
  const mg = await anon.rpc('meine_gruppe');
  erwarte(mg.error || !mg.data || mg.data.length === 0, 'meine_gruppe liefert Daten ohne Login');
});

await pruefe('c', 'Registrierung mit Zufallsadresse scheitert', async () => {
  const { data, error } = await neuerClient().auth.signUp({
    email: `kurztest-${randomUUID()}@example.org`,
    password: `Kt-${randomUUID()}-${randomUUID()}`,
  });
  erwarte(error || !data?.session, 'Registrierung hat eine Sitzung geliefert');
  erwarte(error, 'Registrierung wurde nicht abgelehnt (Sign-ups müssen aus sein)');
});

await pruefe('d', 'test1 meldet sich an, meine_gruppe liefert __test__', async () => {
  erwarte(!e1, `Anmeldung test1 fehlgeschlagen: ${e1?.message}`);
  const { data, error } = await c1.rpc('meine_gruppe');
  erwarte(!error, error?.message);
  erwarte(Array.isArray(data) && data.length === 1, 'keine Gruppe gefunden');
  erwarte(data[0].name === '__test__', 'test1 ist nicht in der Gruppe __test__');
  gruppeId = data[0].gruppe_id;
});

await pruefe('e', 'test1 schreibt, test2 liest, direktes insert scheitert', async () => {
  erwarte(gruppeId, 'ohne Gruppe aus (d) nicht prüfbar');
  erwarte(!e2, `Anmeldung test2 fehlgeschlagen: ${e2?.message}`);
  const id = `kurztest-${randomUUID()}`;
  const t = hlc();
  const w = await c1.rpc('sync_schreiben', {
    aenderungen: [
      {
        gruppe_id: gruppeId,
        plan_id: 'kurztest',
        typ: 'plan',
        id,
        daten: { name: 'Kurztest' },
        zeiten: { name: t },
        geloescht: null,
      },
    ],
  });
  erwarte(!w.error, w.error?.message);
  erwarte(w.data?.abgelehnt?.length === 0, `Eintrag abgelehnt: ${JSON.stringify(w.data?.abgelehnt)}`);
  const r = await c2.from('eintraege').select('id,daten').eq('gruppe_id', gruppeId).eq('id', id);
  erwarte(!r.error, r.error?.message);
  erwarte(r.data?.length === 1 && r.data[0].daten?.name === 'Kurztest', 'test2 sieht den Eintrag nicht');
  const ins = await c1.from('eintraege').insert({
    gruppe_id: gruppeId,
    plan_id: 'kurztest',
    typ: 'plan',
    id: `direkt-${randomUUID()}`,
    daten: {},
    zeiten: {},
  });
  erwarte(ins.error, 'direktes insert wurde nicht abgelehnt');
});

await pruefe('f', 'testgruppe_leeren leert die Gruppe', async () => {
  erwarte(gruppeId, 'ohne Gruppe aus (d) nicht prüfbar');
  const { error } = await c1.rpc('testgruppe_leeren');
  erwarte(!error, error?.message);
  const r = await c1.from('eintraege').select('id').eq('gruppe_id', gruppeId);
  erwarte(!r.error, r.error?.message);
  erwarte(r.data.length === 0, `${r.data.length} Einträge übrig`);
});

if (e3) {
  melde(
    'g',
    'konto_loeschen löscht test3 wirklich',
    'ÜBERSPRUNGEN',
    'test3 kann sich nicht anmelden (evtl. beim letzten Lauf gelöscht). Lege das Konto neu an, siehe docs/supabase-einrichtung.md, Abschnitt "Kurztest wiederholen"',
  );
} else {
  await pruefe('g', 'konto_loeschen löscht test3 wirklich', async () => {
    const { error } = await c3.rpc('konto_loeschen');
    erwarte(!error, error?.message);
    const nochmal = await anmelden(3);
    erwarte(nochmal.error, 'test3 kann sich nach dem Löschen noch anmelden');
  });
}

console.log(fehler === 0 ? '\nAlle Prüfungen in Ordnung.' : `\n${fehler} Prüfung(en) mit FEHLER.`);
process.exit(fehler === 0 ? 0 : 1);
