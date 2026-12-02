import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { supabaseTransport, zuTransportFehler } from './supabaseTransport';
import { TransportFehler } from './transport';

type Antwort = { data?: unknown; error?: unknown; status?: number };

/** Minimaler Ersatz-Client: nur das, was der Transport anfasst */
function fake(o: { rpc?: Antwort | Error; abfrage?: Antwort | Error } = {}) {
  const aufrufe: Record<string, unknown[]> = {};
  const merke = (n: string, ...a: unknown[]) => (aufrufe[n] ??= []).push(a);
  const antwort = (a: Antwort | Error | undefined) => (a instanceof Error ? Promise.reject(a) : Promise.resolve(a ?? { data: [] }));
  const kette: Record<string, unknown> = {};
  for (const n of ['select', 'eq', 'gt', 'order']) kette[n] = (...a: unknown[]) => (merke(n, ...a), kette);
  kette.limit = (...a: unknown[]) => (merke('limit', ...a), antwort(o.abfrage));
  let authFn: ((e: string, s: unknown) => void) | null = null;
  const kanal = {
    on: vi.fn((...a: unknown[]) => (merke('on', ...a), kanal)),
    subscribe: vi.fn((_fn?: (status: string) => void) => kanal),
  };
  const sb = {
    rpc: (...a: unknown[]) => (merke('rpc', ...a), antwort(o.rpc)),
    from: (...a: unknown[]) => (merke('from', ...a), kette),
    channel: vi.fn((n: string) => (merke('channel', n), kanal)),
    removeChannel: vi.fn(() => Promise.resolve('ok')),
    auth: { onAuthStateChange: vi.fn((fn: (e: string, s: unknown) => void) => ((authFn = fn), { data: { subscription: {} } })) },
    realtime: { setAuth: vi.fn() },
  };
  return { sb: sb as unknown as SupabaseClient, roh: sb, kanal, aufrufe, auth: (e: string, s: unknown) => authFn?.(e, s) };
}

describe('zuTransportFehler', () => {
  it.each([
    ['fetch-Fehler', new TypeError('Failed to fetch'), undefined, 'offline'],
    ['Funktions-Fetch-Fehler', Object.assign(new Error('x'), { name: 'FunctionsFetchError' }), undefined, 'offline'],
    ['Fehler ohne Status', { message: 'irgendwas' }, undefined, 'offline'],
    ['Status 0', { message: 'weg', code: 'X' }, 0, 'offline'],
    ['Status 401', { message: 'nein', code: 'X' }, 401, 'anmeldung'],
    ['JWT abgelaufen', { message: 'JWT expired', code: 'PGRST303' }, 400, 'anmeldung'],
    ['PGRST301', { message: 'x', code: 'PGRST301' }, 400, 'anmeldung'],
    ['Datenbankfehler', { message: 'kaputt', code: '42P01' }, 404, 'server'],
    ['Status 500', { message: 'boom', code: 'X' }, 500, 'server'],
  ])('%s', (_n, fehler, status, art) => {
    expect(zuTransportFehler(fehler, status as number | undefined).art).toBe(art);
  });

  it('lässt TransportFehler unverändert', () => {
    const f = new TransportFehler('server', 'x');
    expect(zuTransportFehler(f)).toBe(f);
  });
});

describe('supabaseTransport', () => {
  it('schreibe ruft sync_schreiben und wandelt bigint-Strings um', async () => {
    const { sb, aufrufe } = fake({
      rpc: { data: { serverzeit: '1700000000000', abgelehnt: [{ index: 1, grund: 'x' }], seq_max: '42' }, status: 200 },
    });
    const antwort = await supabaseTransport(sb).schreibe([]);
    expect(antwort).toEqual({ serverzeit: 1700000000000, abgelehnt: [{ index: 1, grund: 'x' }], seq_max: 42 });
    expect(aufrufe.rpc[0]).toEqual(['sync_schreiben', { aenderungen: [] }]);
  });

  it('schreibe: fehlerhafte Antwort ist ein Serverfehler', async () => {
    for (const data of [null, {}, { serverzeit: 'abc', abgelehnt: [], seq_max: 1 }, { serverzeit: 1, abgelehnt: 'x', seq_max: 1 }]) {
      const { sb } = fake({ rpc: { data } });
      await expect(supabaseTransport(sb).schreibe([])).rejects.toMatchObject({ art: 'server' });
    }
  });

  it('schreibe bildet Fehler ab (Status, Netz)', async () => {
    const a = fake({ rpc: { error: { message: 'Unauthorized' }, status: 401 } });
    await expect(supabaseTransport(a.sb).schreibe([])).rejects.toMatchObject({ art: 'anmeldung' });
    const b = fake({ rpc: new TypeError('Failed to fetch') });
    await expect(supabaseTransport(b.sb).schreibe([])).rejects.toMatchObject({ art: 'offline' });
    const c = fake({ rpc: { error: { message: 'boom', code: 'P0001' }, status: 400 } });
    await expect(supabaseTransport(c.sb).schreibe([])).rejects.toMatchObject({ art: 'server' });
  });

  it('hole fragt nach Gruppe und seq und wandelt seq um', async () => {
    const zeile = { plan_id: 'p', typ: 'plan', id: 'i', daten: {}, zeiten: {}, geloescht: null, seq: '7' };
    const { sb, aufrufe } = fake({ abfrage: { data: [zeile], status: 200 } });
    const z = await supabaseTransport(sb).hole('g1', 3, 500);
    expect(z).toEqual([{ ...zeile, seq: 7 }]);
    expect(aufrufe.from[0]).toEqual(['eintraege']);
    expect(aufrufe.eq[0]).toEqual(['gruppe_id', 'g1']);
    expect(aufrufe.gt[0]).toEqual(['seq', 3]);
    expect(aufrufe.limit[0]).toEqual([500]);
  });

  it('hole: kaputte Zeile oder Fehler', async () => {
    const a = fake({ abfrage: { data: [{ seq: 'x' }] } });
    await expect(supabaseTransport(a.sb).hole('g', 0, 1)).rejects.toMatchObject({ art: 'server' });
    const b = fake({ abfrage: { error: { message: 'JWT expired' }, status: 401 } });
    await expect(supabaseTransport(b.sb).hole('g', 0, 1)).rejects.toMatchObject({ art: 'anmeldung' });
  });

  it('beiAenderung abonniert den Kanal, ruft fn und meldet ab', () => {
    const { sb, roh, kanal, aufrufe } = fake();
    const fn = vi.fn();
    const ab = supabaseTransport(sb).beiAenderung('g1', fn);
    expect(aufrufe.channel[0]).toEqual(['eintraege-g1']);
    const [art, filter, rueck] = kanal.on.mock.calls[0] as unknown as [string, Record<string, unknown>, () => void];
    expect(art).toBe('postgres_changes');
    expect(filter).toMatchObject({ table: 'eintraege', filter: 'gruppe_id=eq.g1' });
    rueck();
    expect(fn).toHaveBeenCalledTimes(1);
    ab();
    expect(roh.removeChannel).toHaveBeenCalledWith(kanal);
  });

  it('meldet sich nach bestätigtem Abo einmal, bei Fehlern nicht', () => {
    const { sb, kanal } = fake();
    const fn = vi.fn();
    supabaseTransport(sb).beiAenderung('g1', fn);
    const status = kanal.subscribe.mock.calls[0][0] as (s: string) => void;
    status('CHANNEL_ERROR');
    status('TIMED_OUT');
    expect(fn).not.toHaveBeenCalled();
    status('SUBSCRIBED');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('gibt Realtime das neue Token, einmal je Client', () => {
    const f = fake();
    supabaseTransport(f.sb);
    supabaseTransport(f.sb);
    expect(f.roh.auth.onAuthStateChange).toHaveBeenCalledTimes(1);
    f.auth('TOKEN_REFRESHED', { access_token: 'neu' });
    f.auth('SIGNED_IN', { access_token: 'eins' });
    f.auth('SIGNED_OUT', null);
    expect(f.roh.realtime.setAuth.mock.calls).toEqual([['neu'], ['eins']]);
  });
});
