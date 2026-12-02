import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  anmeldeFehlerText,
  KontoDienst,
  START_ZEITLIMIT_MS,
  type KontoAbhaengigkeiten,
  type KontoClient,
  type KontoNutzer,
  type KontoZustand,
} from './konto';

const NUTZER: KontoNutzer = { id: 'u-alex', email: 'alex@beispiel.test', user_metadata: {} };
const GRUPPE = { gruppe_id: 'g-1', name: 'Familie Sonne', mitglieder: [] };

interface FakeOptionen {
  sitzung?: KontoNutzer | null;
  anmeldeFehler?: { message: string; code?: string; status?: number; name?: string } | null;
  anmeldeWurf?: unknown;
  gruppen?: unknown[] | null;
  rpcFehler?: boolean;
  /** getSession liefert keine Sitzung, aber einen Netzfehler (abgelaufenes Token ohne Netz) */
  sitzungNetzFehler?: boolean;
}

function baueClient(o: FakeOptionen = {}) {
  let nutzer: KontoNutzer | null = o.sitzung ?? null;
  let hoerer: ((ereignis: string, sitzung: { user: KontoNutzer } | null) => void) | null = null;
  const client = {
    auth: {
      signInWithPassword: vi.fn(async () => {
        if (o.anmeldeWurf !== undefined) throw o.anmeldeWurf;
        if (o.anmeldeFehler) return { data: { user: null }, error: o.anmeldeFehler };
        nutzer = NUTZER;
        return { data: { user: NUTZER }, error: null };
      }),
      getSession: vi.fn(async () =>
        o.sitzungNetzFehler
          ? { data: { session: null }, error: { message: 'Failed to fetch', name: 'AuthRetryableFetchError', status: 0 } }
          : { data: { session: nutzer ? { user: nutzer } : null }, error: null },
      ),
      onAuthStateChange: vi.fn((fn: typeof hoerer) => {
        hoerer = fn;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      }),
      signOut: vi.fn(async () => {
        nutzer = null;
        return { error: null };
      }),
      updateUser: vi.fn(async (a: { password?: string; data?: Record<string, unknown> }) => {
        nutzer = { ...(nutzer as KontoNutzer), user_metadata: { ...nutzer?.user_metadata, ...a.data } };
        return { data: { user: nutzer }, error: null };
      }),
    },
    rpc: vi.fn(async (name: string) => {
      if (name !== 'meine_gruppe') return { data: null, error: { message: 'unbekannt' } };
      if (o.rpcFehler) return { data: null, error: { message: 'Failed to fetch' } };
      return { data: o.gruppen === undefined ? [GRUPPE] : o.gruppen, error: null };
    }),
  };
  return { client: client as unknown as KontoClient & typeof client, sende: (e: string, s: { user: KontoNutzer } | null) => hoerer?.(e, s) };
}

function baueDienst(o: FakeOptionen & { ausgang?: number; online?: boolean } = {}, holeClientOverride?: () => Promise<KontoClient>) {
  const { client, sende } = baueClient(o);
  const geloescht: string[] = [];
  const reihenfolge: string[] = [];
  const speicher = new Map<string, string>();
  const d: KontoAbhaengigkeiten = {
    holeClient: holeClientOverride ?? (async () => client),
    zaehleAusgang: vi.fn(async () => o.ausgang ?? 0),
    loescheDb: vi.fn(async (id: string) => {
      reihenfolge.push('loesche');
      geloescht.push(id);
    }),
    speicher: { get: (k) => speicher.get(k) ?? null, set: (k, v) => void speicher.set(k, v), entferne: (k) => void speicher.delete(k) },
    istOnline: () => o.online ?? true,
  };
  client.auth.signOut.mockImplementation(async () => {
    reihenfolge.push('signOut');
    return { error: null };
  });
  const dienst = new KontoDienst(d);
  const zustaende: KontoZustand[] = [];
  dienst.beiAenderung(() => zustaende.push(dienst.zustand));
  return { dienst, client, sende, geloescht, reihenfolge, zustaende, speicher, d };
}

describe('anmeldeFehlerText', () => {
  it('falsche Zugangsdaten', () => {
    expect(anmeldeFehlerText({ code: 'invalid_credentials', message: 'x' }, true)).toBe('E-Mail oder Kennwort stimmt nicht.');
    expect(anmeldeFehlerText({ message: 'Invalid login credentials' }, true)).toBe('E-Mail oder Kennwort stimmt nicht.');
  });
  it('kein Netz', () => {
    const netz = 'Für die Anmeldung brauchst du Internet.';
    expect(anmeldeFehlerText(new TypeError('Failed to fetch'), true)).toBe(netz);
    expect(anmeldeFehlerText({ message: 'fetch failed', status: 0 }, true)).toBe(netz);
    expect(anmeldeFehlerText({ message: 'irgendwas', status: 0 }, true)).toBe(netz);
    expect(anmeldeFehlerText({ message: 'irgendwas' }, false)).toBe(netz);
  });
  it('alles andere ist freundlich und nennt keine Einzelheiten', () => {
    const t = anmeldeFehlerText({ message: 'alex@beispiel.test kaputt', status: 500 }, true);
    expect(t).toMatch(/Anmeldung/);
    expect(t).not.toContain('alex@');
  });
});

describe('Start', () => {
  it('ohne Sitzung: Gast', async () => {
    const { dienst } = baueDienst();
    expect(dienst.zustand).toEqual({ art: 'laedt' });
    await dienst.starte();
    expect(dienst.zustand).toEqual({ art: 'gast' });
  });

  it('mit Sitzung: angemeldet samt Gruppe, Start-Kennwort noch nicht geändert', async () => {
    const { dienst } = baueDienst({ sitzung: NUTZER });
    await dienst.starte();
    expect(dienst.zustand).toEqual({
      art: 'angemeldet',
      userId: 'u-alex',
      email: 'alex@beispiel.test',
      gruppe: { id: 'g-1', name: 'Familie Sonne' },
      startKennwort: true,
    });
  });

  it('ohne Gruppe ist gruppe null', async () => {
    const { dienst } = baueDienst({ sitzung: NUTZER, gruppen: [] });
    await dienst.starte();
    expect(dienst.zustand).toMatchObject({ art: 'angemeldet', gruppe: null });
  });

  it('kennwort_geaendert gesetzt: kein Start-Kennwort mehr', async () => {
    const { dienst } = baueDienst({ sitzung: { ...NUTZER, user_metadata: { kennwort_geaendert: true } } });
    await dienst.starte();
    expect(dienst.zustand).toMatchObject({ startKennwort: false });
  });

  it('offline: die zuletzt bekannte Gruppe kommt aus dem Merkzettel', async () => {
    const an = baueDienst({ sitzung: NUTZER });
    await an.dienst.starte();
    const aus = baueDienst({ sitzung: NUTZER, rpcFehler: true });
    for (const [k, v] of an.speicher) aus.speicher.set(k, v);
    await aus.dienst.starte();
    expect(aus.dienst.zustand).toMatchObject({ art: 'angemeldet', gruppe: { id: 'g-1', name: 'Familie Sonne' } });
  });

  it('wenn das Laden der Sitzung scheitert, bleibt man Gast', async () => {
    const dienst = new KontoDienst({
      ...baueDienst().d,
      holeClient: () => Promise.reject(new Error('kein Netz')),
    });
    await dienst.starte();
    expect(dienst.zustand).toEqual({ art: 'gast' });
  });

  it('Abmeldung in einem anderen Tab macht zum Gast', async () => {
    const { dienst, sende } = baueDienst({ sitzung: NUTZER });
    await dienst.starte();
    sende('SIGNED_OUT', null);
    expect(dienst.zustand).toEqual({ art: 'gast' });
  });
});

describe('anmelden', () => {
  it('ok: angemeldet mit Gruppe', async () => {
    const { dienst, client } = baueDienst();
    await dienst.starte();
    expect(await dienst.anmelden('  alex@beispiel.test ', 'geheim-geheim-1')).toBeNull();
    expect(client.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'alex@beispiel.test', password: 'geheim-geheim-1' });
    expect(dienst.zustand).toMatchObject({ art: 'angemeldet', userId: 'u-alex', gruppe: { id: 'g-1' } });
  });

  it('falsches Kennwort', async () => {
    const { dienst } = baueDienst({ anmeldeFehler: { message: 'Invalid login credentials', code: 'invalid_credentials', status: 400 } });
    await dienst.starte();
    expect(await dienst.anmelden('alex@beispiel.test', 'falsch')).toBe('E-Mail oder Kennwort stimmt nicht.');
    expect(dienst.zustand).toEqual({ art: 'gast' });
  });

  it('offline: Netzfehler wird freundlich gemeldet', async () => {
    const { dienst } = baueDienst({ anmeldeWurf: new TypeError('Failed to fetch') });
    await dienst.starte();
    expect(await dienst.anmelden('alex@beispiel.test', 'x')).toBe('Für die Anmeldung brauchst du Internet.');
  });

  it('leere Eingaben werden gar nicht erst gesendet', async () => {
    const { dienst, client } = baueDienst();
    await dienst.starte();
    expect(await dienst.anmelden('', '')).toMatch(/E-Mail/);
    expect(client.auth.signInWithPassword).not.toHaveBeenCalled();
  });
});

describe('abmelden', () => {
  it('abmelden warnt bei offenem ausgang und meldet nicht ab', async () => {
    const { dienst, client, geloescht } = baueDienst({ sitzung: NUTZER, ausgang: 2 });
    await dienst.starte();
    expect(await dienst.abmelden()).toBe('wartend');
    expect(client.auth.signOut).not.toHaveBeenCalled();
    expect(geloescht).toEqual([]);
    expect(dienst.zustand.art).toBe('angemeldet');
  });

  it('trotzWartender löscht die DB und meldet ab (erst löschen, dann signOut)', async () => {
    const { dienst, geloescht, reihenfolge } = baueDienst({ sitzung: NUTZER, ausgang: 3 });
    await dienst.starte();
    expect(await dienst.abmelden({ trotzWartender: true })).toBe('ok');
    expect(geloescht).toEqual(['u-alex']);
    expect(reihenfolge).toEqual(['loesche', 'signOut']);
    expect(dienst.zustand).toEqual({ art: 'gast' });
  });

  it('leerer Ausgang: ohne Rückfrage abmelden, Merkzettel der Gruppe wird gelöscht', async () => {
    const { dienst, geloescht, speicher } = baueDienst({ sitzung: NUTZER, ausgang: 0 });
    await dienst.starte();
    expect(speicher.size).toBe(2); // Gruppe und letzter Nutzer
    expect(await dienst.abmelden()).toBe('ok');
    expect(geloescht).toEqual(['u-alex']);
    expect(speicher.size).toBe(0);
    expect(dienst.zustand).toEqual({ art: 'gast' });
  });

  it('während des Abmeldens wird die Oberfläche freigegeben (Sync-Motor aus), bevor die DB gelöscht wird', async () => {
    const { dienst, zaehle } = (() => {
      const b = baueDienst({ sitzung: NUTZER });
      return { dienst: b.dienst, zaehle: b.zustaende };
    })();
    await dienst.starte();
    zaehle.length = 0;
    await dienst.abmelden();
    expect(zaehle.map((z) => z.art)).toEqual(['laedt', 'gast']);
  });

  it('scheitert das Löschen, bleibt man angemeldet und bekommt den Fehler zurück', async () => {
    const b = baueDienst({ sitzung: NUTZER });
    (b.d.loescheDb as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('kaputt'));
    await b.dienst.starte();
    await expect(b.dienst.abmelden()).rejects.toThrow('kaputt');
    expect(b.dienst.zustand.art).toBe('angemeldet');
  });

  it('ohne Anmeldung: nichts zu tun', async () => {
    const { dienst } = baueDienst();
    await dienst.starte();
    expect(await dienst.abmelden()).toBe('ok');
  });
});

describe('aendereKennwort', () => {
  it('11 Zeichen werden abgelehnt, ohne den Server zu fragen', async () => {
    const { dienst, client } = baueDienst({ sitzung: NUTZER });
    await dienst.starte();
    expect(await dienst.aendereKennwort('12345678901')).toMatch(/mindestens 12 Zeichen/);
    expect(client.auth.updateUser).not.toHaveBeenCalled();
  });

  it('12 Zeichen gehen durch und setzen den Merker', async () => {
    const { dienst, client } = baueDienst({ sitzung: NUTZER });
    await dienst.starte();
    expect(dienst.zustand).toMatchObject({ startKennwort: true });
    expect(await dienst.aendereKennwort('123456789012')).toBeNull();
    expect(client.auth.updateUser).toHaveBeenCalledWith({ password: '123456789012', data: { kennwort_geaendert: true } });
    expect(dienst.zustand).toMatchObject({ startKennwort: false });
  });

  it('Serverfehler wird als Text zurückgegeben', async () => {
    const { dienst, client } = baueDienst({ sitzung: NUTZER });
    await dienst.starte();
    client.auth.updateUser.mockResolvedValueOnce({ data: { user: null }, error: { message: 'x', code: 'same_password' } } as never);
    expect(await dienst.aendereKennwort('123456789012')).toMatch(/anders/);
    expect(dienst.zustand).toMatchObject({ startKennwort: true });
  });

  it('ohne Anmeldung nicht möglich', async () => {
    const { dienst } = baueDienst();
    await dienst.starte();
    expect(await dienst.aendereKennwort('123456789012')).toMatch(/angemeldet/);
  });
});

describe('loescheKonto', () => {
  it('ist noch nicht freigeschaltet', async () => {
    const { dienst } = baueDienst({ sitzung: NUTZER });
    await dienst.starte();
    expect(await dienst.loescheKonto()).toMatch(/noch nicht/);
  });
});

describe('Offline-Start und Zeitlimit', () => {
  afterEach(() => vi.useRealTimers());

  /** Erst online anmelden, damit Gruppe und letzter Nutzer gemerkt sind */
  async function gemerkt() {
    const an = baueDienst({ sitzung: NUTZER });
    await an.dienst.starte();
    return an.speicher;
  }

  it('abgelaufenes Token ohne Netz: bleibt angemeldet mit der Gruppe, TOKEN_REFRESHED rückt den Stand gerade', async () => {
    const speicher = await gemerkt();
    const b = baueDienst({ sitzungNetzFehler: true, rpcFehler: true });
    for (const [k, v] of speicher) b.speicher.set(k, v);
    await b.dienst.starte();
    expect(b.dienst.zustand).toEqual({
      art: 'angemeldet',
      userId: 'u-alex',
      email: 'alex@beispiel.test',
      gruppe: { id: 'g-1', name: 'Familie Sonne' },
      startKennwort: false,
    });
    // Netz ist wieder da: Token erneuert, Gruppe und Kennwort-Merker kommen frisch vom Server
    b.client.rpc.mockImplementation(async () => ({ data: [{ ...GRUPPE, name: 'Neuer Name' }], error: null }));
    b.sende('TOKEN_REFRESHED', { user: { ...NUTZER, user_metadata: { kennwort_geaendert: true } } });
    await vi.waitFor(() => expect(b.dienst.zustand).toMatchObject({ gruppe: { name: 'Neuer Name' }, startKennwort: false }));
  });

  it('ohne gemerkten Nutzer und Netzfehler: Gast; spätes SIGNED_IN macht angemeldet', async () => {
    const b = baueDienst({ sitzungNetzFehler: true });
    await b.dienst.starte();
    expect(b.dienst.zustand).toEqual({ art: 'gast' });
    b.sende('SIGNED_IN', { user: NUTZER });
    await vi.waitFor(() => expect(b.dienst.zustand).toMatchObject({ art: 'angemeldet', userId: 'u-alex' }));
  });

  it('echte Abmeldung (keine Sitzung, kein Fehler) vergisst den gemerkten Nutzer', async () => {
    const speicher = await gemerkt();
    const b = baueDienst();
    for (const [k, v] of speicher) b.speicher.set(k, v);
    await b.dienst.starte();
    expect(b.dienst.zustand).toEqual({ art: 'gast' });
    expect(b.speicher.size).toBe(0);
  });

  it('SIGNED_OUT vergisst Gruppe und Nutzer, löscht aber nicht die Sync-Datenbank', async () => {
    const b = baueDienst({ sitzung: NUTZER });
    await b.dienst.starte();
    b.sende('SIGNED_OUT', null);
    expect(b.dienst.zustand).toEqual({ art: 'gast' });
    expect(b.speicher.size).toBe(0);
    expect(b.d.loescheDb).not.toHaveBeenCalled();
  });

  it('Zeitlimit: hängt der Start, geht es mit dem Gemerkten weiter; die späte Sitzung rückt den Stand gerade', async () => {
    const speicher = await gemerkt();
    vi.useFakeTimers();
    let frei!: (c: KontoClient) => void;
    const haengt = new Promise<KontoClient>((ok) => (frei = ok));
    const b = baueDienst({ sitzung: NUTZER, gruppen: [{ ...GRUPPE, name: 'Spaet' }] }, () => haengt);
    for (const [k, v] of speicher) b.speicher.set(k, v);
    const start = b.dienst.starte();
    await vi.advanceTimersByTimeAsync(START_ZEITLIMIT_MS);
    await start;
    expect(b.dienst.zustand).toMatchObject({ art: 'angemeldet', gruppe: { name: 'Familie Sonne' } });
    frei(b.client);
    await vi.advanceTimersByTimeAsync(10);
    expect(b.dienst.zustand).toMatchObject({ art: 'angemeldet', gruppe: { name: 'Spaet' } });
  });

  it('Zeitlimit ohne Gemerktes: Gast', async () => {
    vi.useFakeTimers();
    const b = baueDienst({}, () => new Promise<KontoClient>(() => undefined));
    const start = b.dienst.starte();
    expect(b.dienst.zustand).toEqual({ art: 'laedt' });
    await vi.advanceTimersByTimeAsync(START_ZEITLIMIT_MS);
    await start;
    expect(b.dienst.zustand).toEqual({ art: 'gast' });
  });
});
