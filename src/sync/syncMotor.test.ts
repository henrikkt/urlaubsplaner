import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aktualisiereBlock, setzeBlockStatus } from '../lib/plan';
import { IMMER, type Plan } from '../lib/types';
import { testplan } from '../test/testplan';
import { eintragsSchluessel, setzePlaeneZusammen, zerlegePlan } from './eintraege';
import { LokaleSyncDb } from './lokaleDb';
import { SyncMotor, type SyncZustand } from './syncMotor';
import { SpeicherServer, type SyncTransport } from './transport';

const START = Date.UTC(2027, 0, 15, 12, 0, 0);
const STUNDE = 3_600_000;
const GRUPPE = 'g1';
let dbNr = 0;
let zeit = START;
const vergeht = (ms = 1000) => {
  zeit += ms;
};

interface Geraet {
  db: LokaleSyncDb;
  motor: SyncMotor;
  transport: SyncTransport;
  zustaende: SyncZustand[];
}
const geoeffnet: Geraet[] = [];

async function geraet(server: SpeicherServer, userId: string, abweichung = 0, huelle?: (t: SyncTransport) => SyncTransport): Promise<Geraet> {
  const db = await LokaleSyncDb.oeffne(`${userId}-${++dbNr}`);
  const transport = huelle ? huelle(server.transportFuer(userId, [GRUPPE])) : server.transportFuer(userId, [GRUPPE]);
  const motor = new SyncMotor({ db, transport, gruppeId: GRUPPE, jetzt: () => zeit + abweichung });
  const zustaende: SyncZustand[] = [];
  motor.beiZustand((z) => zustaende.push(z));
  const g = { db, motor, transport, zustaende };
  geoeffnet.push(g);
  return g;
}

async function planVon(g: Geraet): Promise<Plan> {
  const { plaene } = setzePlaeneZusammen(await g.db.alleEintraege(), {});
  expect(plaene).toHaveLength(1);
  return plaene[0];
}

/** Zeit vorspulen und danach echte Mikro-Aufgaben (IndexedDB) abwarten */
async function vorspulen(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  for (let i = 0; i < 200; i++) await new Promise((ok) => setImmediate(ok));
}

/** Beide Geräte müssen exakt dieselben Einträge haben (inklusive Zeitstempel) */
async function pruefeGleich(...geraete: Geraet[]): Promise<void> {
  const stand = async (g: Geraet) =>
    (await g.db.alleEintraege()).sort((x, y) => eintragsSchluessel(x).localeCompare(eintragsSchluessel(y)));
  const erster = await stand(geraete[0]);
  for (const g of geraete.slice(1)) expect(await stand(g)).toEqual(erster);
}

const block = (p: Plan, id: string) => p.bloecke.find((b) => b.id === id)!;

/** A legt den Testplan an, beide Geräte gleichen ab */
async function ausgangslage(a: Geraet, b: Geraet): Promise<Plan> {
  await a.motor.aendere(null, testplan());
  await a.motor.synchronisiereJetzt();
  await b.motor.synchronisiereJetzt();
  return planVon(a);
}

afterEach(() => {
  vi.useRealTimers();
  for (const g of geoeffnet.splice(0)) {
    g.motor.stop();
    g.db.schliesse();
  }
  zeit = START;
});

describe('SyncMotor', () => {
  it('B sieht die Änderung von A', async () => {
    const server = new SpeicherServer(() => zeit);
    const a = await geraet(server, 'A');
    const b = await geraet(server, 'B');
    const plan = await ausgangslage(a, b);
    const bPlan = await planVon(b);
    expect(bPlan).toEqual(plan);
    expect(bPlan.name).toBe('Testplan 2027');

    vergeht();
    await a.motor.aendere(plan, { ...plan, name: 'Sommer mit Alex und Sam' });
    await a.motor.synchronisiereJetzt();
    await b.motor.synchronisiereJetzt();
    expect((await planVon(b)).name).toBe('Sommer mit Alex und Sam');
    expect(a.zustaende.at(-1)?.art).toBe('synchron');
  });

  it('zwei Geraete, verschiedene Felder', async () => {
    const server = new SpeicherServer(() => zeit);
    const a = await geraet(server, 'A');
    const b = await geraet(server, 'B');
    const start = await ausgangslage(a, b);

    vergeht();
    await a.motor.aendere(start, aktualisiereBlock(start, 'b1', { notiz: 'Strandkorb mieten' }));
    vergeht();
    await b.motor.aendere(start, setzeBlockStatus(start, 'b1', 'p2', 'Beantragt'));
    await a.motor.synchronisiereJetzt();
    await b.motor.synchronisiereJetzt();
    await a.motor.synchronisiereJetzt();

    for (const g of [a, b]) {
      const b1 = block(await planVon(g), 'b1');
      expect(b1.notiz).toBe('Strandkorb mieten');
      expect(b1.status.p2).toBe('Beantragt');
    }
    await pruefeGleich(a, b);
  });

  it('gleiches Feld: der spaetere gewinnt auf beiden Geraeten', async () => {
    const server = new SpeicherServer(() => zeit);
    const a = await geraet(server, 'A');
    const b = await geraet(server, 'B');
    const start = await ausgangslage(a, b);

    vergeht();
    await b.motor.aendere(start, aktualisiereBlock(start, 'b1', { notiz: 'von Sam' }));
    vergeht();
    await a.motor.aendere(start, aktualisiereBlock(start, 'b1', { notiz: 'von Alex' }));
    // B synchronisiert zuerst, danach A, trotzdem gewinnt der spätere Wert (Alex)
    await b.motor.synchronisiereJetzt();
    await a.motor.synchronisiereJetzt();
    await b.motor.synchronisiereJetzt();
    for (const g of [a, b]) expect(block(await planVon(g), 'b1').notiz).toBe('von Alex');
    await pruefeGleich(a, b);
  });

  it('offline: Änderungen und Löschen warten, danach sind beide Stände gleich', async () => {
    const server = new SpeicherServer(() => zeit);
    const a = await geraet(server, 'A');
    const b = await geraet(server, 'B');
    const start = await ausgangslage(a, b);

    server.offline.add('B');
    vergeht();
    const bNeu = aktualisiereBlock({ ...start, bloecke: start.bloecke.filter((x) => x.id !== 'b3') }, 'b1', { notiz: 'offline' });
    await b.motor.aendere(start, bNeu);
    await b.motor.synchronisiereJetzt();
    const offlineZustand = b.zustaende.find((z) => z.art === 'offline');
    expect(offlineZustand).toBeDefined();
    expect(offlineZustand?.art === 'offline' && offlineZustand.wartend).toBeGreaterThan(0);

    vergeht();
    await a.motor.aendere(start, aktualisiereBlock(start, 'b2', { notiz: 'von A' }));
    await a.motor.synchronisiereJetzt();

    server.offline.delete('B');
    vergeht();
    await b.motor.synchronisiereJetzt();
    await a.motor.synchronisiereJetzt();

    const pa = await planVon(a);
    const pb = await planVon(b);
    expect(pa).toEqual(pb);
    await pruefeGleich(a, b);
    expect(pa.bloecke.some((x) => x.id === 'b3')).toBe(false);
    expect(block(pa, 'b1').notiz).toBe('offline');
    expect(block(pa, 'b2').notiz).toBe('von A');
    expect(b.zustaende.at(-1)?.art).toBe('synchron');
  });

  it('abgelehnte Zeile: Zustand fehler/abgelehnt, die anderen werden gesendet', async () => {
    const server = new SpeicherServer(() => zeit);
    const a = await geraet(server, 'A');
    const b = await geraet(server, 'B', 0, (t) => ({
      ...t,
      // Die erste Zeile gehört für den Server zu einer fremden Gruppe und wird abgelehnt
      schreibe: (s) => t.schreibe(s.map((x, i) => (i === 0 ? { ...x, gruppe_id: 'fremd' } : x))),
    }));
    await b.motor.aendere(null, testplan());
    await b.motor.synchronisiereJetzt();

    const z = b.zustaende.at(-1);
    expect(z).toMatchObject({ art: 'fehler', grund: 'abgelehnt', wartend: 0 });
    expect((await b.db.ausgang()).filter((x) => x.abgelehnt === 'Kein Mitglied dieser Gruppe')).toHaveLength(1);
    const alle = (await b.db.alleEintraege()).length;
    expect(server.eintraegeVon(GRUPPE)).toHaveLength(alle - 1);

    // Die abgelehnte Zeile wird nicht noch einmal gesendet
    const schreibe = vi.spyOn(b.transport, 'schreibe');
    await b.motor.synchronisiereJetzt();
    expect(schreibe).not.toHaveBeenCalled();
    void a;
  });

  it('ungueltiger wert wird nicht verteilt', async () => {
    const server = new SpeicherServer(() => zeit);
    const a = await geraet(server, 'A');
    const b = await geraet(server, 'B');
    const start = await ausgangslage(a, b);
    const vorher = server.eintraegeVon(GRUPPE).length;
    const schreibe = vi.spyOn(a.transport, 'schreibe');

    // „Bis“ vor „Von“ ist ungültig
    vergeht();
    const ungueltig = aktualisiereBlock(start, 'b1', { von: '2027-06-10', bis: '2027-06-01' });
    await a.motor.aendere(start, ungueltig);
    const lokalerEintrag = (await a.db.alleEintraege()).find((e) => e.typ === 'block' && e.id === 'b1');
    expect(lokalerEintrag?.daten.bis).toBe('2027-06-01'); // lokal angewendet
    const z = a.zustaende.at(-1);
    expect(z).toMatchObject({ art: 'fehler', grund: 'abgelehnt' });
    const abgelehnt = (await a.db.ausgang()).filter((x) => x.abgelehnt !== undefined);
    expect(abgelehnt).toHaveLength(1);
    expect(abgelehnt[0].abgelehnt).toMatch(/^ungültig: /);

    await a.motor.synchronisiereJetzt();
    expect(schreibe).not.toHaveBeenCalled();
    await b.motor.synchronisiereJetzt();
    expect(block(await planVon(b), 'b1').bis).toBe(block(start, 'b1').bis);
    expect(server.eintraegeVon(GRUPPE)).toHaveLength(vorher);
    expect(a.zustaende.at(-1)).toMatchObject({ art: 'fehler', grund: 'abgelehnt' });

    // Eine gültige Änderung desselben Eintrags ersetzt die Sperre; „von“ geht trotzdem mit
    vergeht();
    // Die Oberfläche hält den eigenen Stand (mit dem ungültigen Block) und ändert darauf weiter
    await a.motor.aendere(ungueltig, aktualisiereBlock(ungueltig, 'b1', { bis: '2027-06-20' }));
    expect((await a.db.ausgang()).filter((x) => x.abgelehnt !== undefined)).toHaveLength(0);
    await a.motor.synchronisiereJetzt();
    await b.motor.synchronisiereJetzt();
    const b1 = block(await planVon(b), 'b1');
    expect(b1.von).toBe('2027-06-10');
    expect(b1.bis).toBe('2027-06-20');
    expect(a.zustaende.at(-1)?.art).toBe('synchron');
  });

  it('Uhr von B 2 Stunden vor: Warnzustand, Zeitstempel bleiben nahe an der Serverzeit', async () => {
    const server = new SpeicherServer(() => zeit);
    const a = await geraet(server, 'A');
    const b = await geraet(server, 'B', 2 * STUNDE);
    const start = await ausgangslage(a, b);

    vergeht();
    await b.motor.aendere(start, aktualisiereBlock(start, 'b1', { notiz: 'Uhr geht vor' }));
    await b.motor.synchronisiereJetzt();

    expect(b.zustaende.at(-1)).toMatchObject({ art: 'fehler', grund: 'uhr' });
    // Der Sync lief trotzdem: A sieht die Änderung
    await a.motor.synchronisiereJetzt();
    expect(block(await planVon(a), 'b1').notiz).toBe('Uhr geht vor');
    const meta = await b.db.meta();
    expect(meta.hlc.ms).toBeLessThanOrEqual(zeit + 2 * STUNDE + 1000);
    for (const e of server.eintraegeVon(GRUPPE)) {
      for (const h of Object.values(e.zeiten)) expect(Number(h.slice(0, 13))).toBeLessThanOrEqual(zeit + 2 * STUNDE + 1000);
    }
  });

  it('Uhr von B mehr als 24 Stunden vor: einmal mit neuem Zeitstempel erneut versucht', async () => {
    const server = new SpeicherServer(() => zeit);
    const a = await geraet(server, 'A');
    const b = await geraet(server, 'B', 30 * STUNDE);
    const schreibe = vi.spyOn(b.transport, 'schreibe');
    await b.motor.aendere(null, testplan());
    await b.motor.synchronisiereJetzt();

    const aufrufe = schreibe.mock.calls.length;
    expect(aufrufe).toBe(2); // erster Versuch abgelehnt, zweiter mit neuen Zeitstempeln
    expect((await b.db.ausgang()).filter((x) => x.abgelehnt !== undefined)).toHaveLength(0);
    expect(b.zustaende.at(-1)).toMatchObject({ art: 'fehler', grund: 'uhr' });
    await a.motor.synchronisiereJetzt();
    expect((await planVon(a)).name).toBe('Testplan 2027');
    for (const e of server.eintraegeVon(GRUPPE)) {
      for (const h of Object.values(e.zeiten)) expect(Number(h.slice(0, 13))).toBeLessThanOrEqual(zeit + 1000);
    }
    // Lokal stehen dieselben Zeitstempel wie auf dem Server (keine Zukunftswerte mehr)
    await pruefeGleich(a, b);
    const serverStand = server
      .eintraegeVon(GRUPPE)
      .map(({ seq: _seq, ...e }) => e)
      .sort((x, y) => eintragsSchluessel(x).localeCompare(eintragsSchluessel(y)));
    const bStand = (await b.db.alleEintraege()).sort((x, y) => eintragsSchluessel(x).localeCompare(eintragsSchluessel(y)));
    expect(bStand).toEqual(serverStand);

    // A ändert später dasselbe Feld, B muss den Wert von A übernehmen
    vergeht();
    const aPlan = await planVon(a);
    await a.motor.aendere(aPlan, aktualisiereBlock(aPlan, 'b1', { notiz: 'von Alex später' }));
    await a.motor.synchronisiereJetzt();
    await b.motor.synchronisiereJetzt();
    expect(block(await planVon(b), 'b1').notiz).toBe('von Alex später');
    await pruefeGleich(a, b);

    // Der Versatz zum Server ist bekannt: eine neue Änderung von B wird beim ersten Versuch angenommen
    vergeht();
    schreibe.mockClear();
    const bPlan = await planVon(b);
    await b.motor.aendere(bPlan, aktualisiereBlock(bPlan, 'b2', { notiz: 'von Sam' }));
    await b.motor.synchronisiereJetzt();
    expect(schreibe).toHaveBeenCalledTimes(1);
    expect((await b.db.ausgang())).toHaveLength(0);
    await a.motor.synchronisiereJetzt();
    expect(block(await planVon(a), 'b2').notiz).toBe('von Sam');
    await pruefeGleich(a, b);
  });

  it('Uhr: scheitert der Neuversand, geht eine spätere Änderung am selben Feld nicht verloren', async () => {
    const server = new SpeicherServer(() => zeit);
    const a = await geraet(server, 'A');
    let aufrufe = 0;
    const b = await geraet(server, 'B', 30 * STUNDE, (t) => ({
      ...t,
      schreibe: async (s) => {
        // Der zweite Aufruf ist der Neuversand mit neuen Zeitstempeln: er scheitert einmal
        if (++aufrufe === 2) throw new Error('Verbindung abgebrochen');
        return t.schreibe(s);
      },
    }));
    const plan = testplan();
    await b.motor.aendere(null, plan);
    await b.motor.synchronisiereJetzt();
    expect(b.zustaende.at(-1)).toMatchObject({ art: 'fehler', grund: 'server' });

    vergeht();
    await b.motor.aendere(plan, aktualisiereBlock(plan, 'b1', { notiz: 'neu von Sam' }));
    await b.motor.synchronisiereJetzt();
    await a.motor.synchronisiereJetzt();
    await b.motor.synchronisiereJetzt();

    expect(block(await planVon(b), 'b1').notiz).toBe('neu von Sam');
    expect(block(await planVon(a), 'b1').notiz).toBe('neu von Sam');
    const serverB1 = server.eintraegeVon(GRUPPE).find((e) => e.typ === 'block' && e.id === 'b1');
    expect(serverB1?.daten.notiz).toBe('neu von Sam');
    await pruefeGleich(a, b);
  });

  it('1200 Aenderungen gehen in drei Sendepaketen', async () => {
    const server = new SpeicherServer(() => zeit);
    const a = await geraet(server, 'A');
    const b = await geraet(server, 'B');
    const plan = testplan();
    const grundzahl = zerlegePlan(plan, () => 'x').length;
    const viele: Plan = {
      ...plan,
      bloecke: [
        ...plan.bloecke,
        ...Array.from({ length: 1200 - grundzahl }, (_, i) => ({
          id: `n${i}`,
          name: `Ausflug ${i}`,
          variante: IMMER,
          wer: 'alle' as const,
          von: '2027-08-02',
          bis: '2027-08-03',
          status: {},
          notiz: '',
        })),
      ],
    };
    expect(zerlegePlan(viele, () => 'x')).toHaveLength(1200);
    const schreibe = vi.spyOn(a.transport, 'schreibe');
    await a.motor.aendere(null, viele);
    await a.motor.synchronisiereJetzt();
    expect(schreibe.mock.calls.map((c) => c[0].length)).toEqual([500, 500, 200]);

    const hole = vi.spyOn(b.transport, 'hole');
    await b.motor.synchronisiereJetzt();
    expect(hole.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect((await planVon(b)).bloecke).toHaveLength(viele.bloecke.length);
    expect((await b.db.meta()).merkpunkt).toBeGreaterThan(0);
  });

  it('Plan löschen markiert den Planeintrag und verschwindet bei B', async () => {
    const server = new SpeicherServer(() => zeit);
    const a = await geraet(server, 'A');
    const b = await geraet(server, 'B');
    const plan = await ausgangslage(a, b);
    vergeht();
    await a.motor.loescheEintraegeVonPlan(plan.id);
    await a.motor.synchronisiereJetzt();
    await b.motor.synchronisiereJetzt();
    expect(setzePlaeneZusammen(await b.db.alleEintraege(), {}).plaene).toHaveLength(0);
  });

  describe('Zeitsteuerung', () => {
    const zaehleHole = (g: Geraet) => vi.spyOn(g.transport, 'hole');

    it('stop beendet Takt und Realtime-Abo', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
      const server = new SpeicherServer(() => zeit);
      const a = await geraet(server, 'A');
      const hole = zaehleHole(a);
      a.motor.start();
      await vorspulen(10);
      expect(server.aboAnzahl(GRUPPE)).toBe(1);
      expect(hole).toHaveBeenCalledTimes(1);

      await vorspulen(60_000);
      expect(hole).toHaveBeenCalledTimes(2); // Takt

      a.motor.stop();
      expect(server.aboAnzahl(GRUPPE)).toBe(0);
      await vorspulen(5 * 60_000);
      expect(hole).toHaveBeenCalledTimes(2);
    });

    it('anstossen bündelt mehrere Aufrufe auf 300 ms', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
      const server = new SpeicherServer(() => zeit);
      const a = await geraet(server, 'A');
      const hole = zaehleHole(a);
      a.motor.start();
      await vorspulen(10);
      hole.mockClear();
      a.motor.anstossen();
      await vorspulen(200);
      a.motor.anstossen();
      await vorspulen(200);
      expect(hole).not.toHaveBeenCalled();
      await vorspulen(150);
      expect(hole).toHaveBeenCalledTimes(1);
    });

    it('nach Fehlern wächst die Wartezeit: 2 s, 4 s, 8 s bis höchstens 60 s', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
      const server = new SpeicherServer(() => zeit);
      server.offline.add('A');
      const a = await geraet(server, 'A');
      const hole = zaehleHole(a);
      a.motor.start();
      await vorspulen(10);
      expect(hole).toHaveBeenCalledTimes(1);
      expect(a.motor.zustand.art).toBe('offline');
      await vorspulen(1900);
      expect(hole).toHaveBeenCalledTimes(1);
      await vorspulen(200); // 2 s
      expect(hole).toHaveBeenCalledTimes(2);
      await vorspulen(3900);
      expect(hole).toHaveBeenCalledTimes(2);
      await vorspulen(200); // 4 s
      expect(hole).toHaveBeenCalledTimes(3);
      // weiter bis zur Obergrenze: 8, 16, 32, dann 60 s
      for (const warte of [8000, 16_000, 32_000, 60_000, 60_000]) await vorspulen(warte + 50);
      const nachObergrenze = hole.mock.calls.length;
      // Takt (60 s) läuft zusätzlich, die Wiederholungen bleiben bei höchstens 60 s Abstand
      expect(nachObergrenze).toBeGreaterThanOrEqual(8);

      // Wieder online: der nächste Versuch klappt, der Zustand wird „synchron“
      server.offline.delete('A');
      await vorspulen(61_000);
      expect(a.motor.zustand.art).toBe('synchron');
    });

    it('zwei Aufrufe gleichzeitig laufen nie parallel, es folgt ein weiterer Durchgang', async () => {
      const server = new SpeicherServer(() => zeit);
      let gleichzeitig = 0;
      let hoechstens = 0;
      const a = await geraet(server, 'A', 0, (t) => ({
        ...t,
        hole: async (...args) => {
          gleichzeitig++;
          hoechstens = Math.max(hoechstens, gleichzeitig);
          await new Promise((ok) => setTimeout(ok, 5));
          try {
            return await t.hole(...args);
          } finally {
            gleichzeitig--;
          }
        },
      }));
      const hole = zaehleHole(a);
      await Promise.all([a.motor.synchronisiereJetzt(), a.motor.synchronisiereJetzt(), a.motor.synchronisiereJetzt()]);
      expect(hoechstens).toBe(1);
      expect(hole).toHaveBeenCalledTimes(2); // ein Lauf plus genau ein Nachlauf
    });
  });
});
