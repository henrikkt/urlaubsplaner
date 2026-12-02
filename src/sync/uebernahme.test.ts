import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { BrowserSpeicher } from '../speicher/browser';
import { leererArbeitsbereich } from '../speicher/arbeitsbereich';
import type { Plan } from '../lib/types';
import { testplan } from '../test/testplan';
import { setzePlaeneZusammen } from './eintraege';
import { LokaleSyncDb } from './lokaleDb';
import { SyncMotor } from './syncMotor';
import { SpeicherServer } from './transport';
import { uebernahmeAenderungen, vorschau, type Konfliktwahl } from './uebernahme';

const GRUPPE = 'g1';
const ZEIT = Date.UTC(2027, 0, 15, 12, 0, 0);
let zeit = ZEIT;
let nr = 0;
let zaehler = 0;
const neueId = () => `neu-${++zaehler}`;
type Geraet = { db: LokaleSyncDb; motor: SyncMotor };
const offen: Geraet[] = [];

afterEach(() => {
  for (const g of offen.splice(0)) {
    g.motor.stop();
    g.db.schliesse();
  }
  zeit = ZEIT;
  zaehler = 0;
});

const plan = (id = 'plan-test', name = 'Testplan 2027'): Plan => ({ ...testplan(), id, name });

async function geraet(server: SpeicherServer, userId: string): Promise<Geraet> {
  const db = await LokaleSyncDb.oeffne(`${userId}-${++nr}`);
  const motor = new SyncMotor({ db, transport: server.transportFuer(userId, [GRUPPE]), gruppeId: GRUPPE, jetzt: () => zeit });
  const g = { db, motor };
  offen.push(g);
  return g;
}

async function gruppeVon(g: Geraet): Promise<Plan[]> {
  return setzePlaeneZusammen(await g.db.alleEintraege(), {}).plaene;
}

/** Ein Gerät gleicht ab, übernimmt und gleicht wieder ab */
async function uebernimm(g: Geraet, lokal: Plan[], wahl: Record<string, Konfliktwahl> = {}) {
  await g.motor.synchronisiereJetzt();
  zeit += 1000;
  await g.motor.schreibeAenderungen(uebernahmeAenderungen(lokal, await gruppeVon(g), wahl, neueId));
  await g.motor.synchronisiereJetzt();
  zeit += 1000;
}

const aktive = (server: SpeicherServer) => server.eintraegeVon(GRUPPE).filter((e) => e.geloescht === null);
const schluessel = (server: SpeicherServer) => aktive(server).map((e) => `${e.plan_id}|${e.typ}|${e.id}`).sort();

describe('vorschau', () => {
  it('erkennt neu, gleiche ID und gleichen Namen', () => {
    const lokal = [plan('a', 'Neu'), plan('b', 'Gleiche ID'), plan('c', 'Gleicher Name')];
    const gruppe = [plan('b', 'Anderer Name'), plan('x', 'Gleicher Name')];
    expect(vorschau(lokal, gruppe).map((v) => [v.planId, v.art, v.zielPlanId])).toEqual([
      ['a', 'neu', undefined],
      ['b', 'gleiche-id', 'b'],
      ['c', 'gleicher-name', 'x'],
    ]);
  });

  it('doppelte lokale IDs: der zweite Plan bekommt eine feste neue ID', () => {
    const lokal = [plan('a', 'Eins'), plan('a', 'Zwei')];
    expect(vorschau(lokal, []).map((x) => x.planId)).toEqual(['a', 'a-2']);
    expect(vorschau(lokal, []).map((x) => x.planId)).toEqual(['a', 'a-2']);
  });
});

describe('uebernahmeAenderungen', () => {
  it('verändert die lokalen Pläne nicht', () => {
    const lokal = [plan()];
    const vorher = structuredClone(lokal);
    uebernahmeAenderungen(lokal, [], {}, neueId);
    expect(lokal).toEqual(vorher);
  });

  it('Feiertage ohne ID bekommen immer dieselbe ID', () => {
    const a = uebernahmeAenderungen([plan()], [], {}, neueId).filter((x) => x.typ === 'feiertag');
    const b = uebernahmeAenderungen([plan()], [], {}, () => 'ganz-anders').filter((x) => x.typ === 'feiertag');
    expect(a.length).toBeGreaterThan(5);
    expect(a.map((x) => x.id)).toEqual(b.map((x) => x.id));
    expect(new Set(a.map((x) => x.id)).size).toBe(a.length);
  });

  it('ueberspringen schreibt nichts', () => {
    expect(uebernahmeAenderungen([plan()], [], { 'plan-test': 'ueberspringen' }, neueId)).toEqual([]);
  });
});

describe('Übernahme ist idempotent (Review Focus 5)', () => {
  it('zweimal übernehmen ergibt dieselben aktiven Einträge', async () => {
    const server = new SpeicherServer(() => zeit);
    const g = await geraet(server, 'alex');
    await uebernimm(g, [plan()]);
    const erste = schluessel(server);
    expect(erste.length).toBeGreaterThan(30);
    await uebernimm(g, [plan()]);
    expect(schluessel(server)).toEqual(erste);
    expect(server.eintraegeVon(GRUPPE)).toHaveLength(erste.length);
    expect(await gruppeVon(g)).toHaveLength(1);
  });

  it('zwei Geräte übernehmen dasselbe Backup ohne Doppelte, auch bei Feiertagen', async () => {
    const server = new SpeicherServer(() => zeit);
    const a = await geraet(server, 'alex');
    const b = await geraet(server, 'sam');
    // Beide übernehmen, bevor sie voneinander wissen
    await a.motor.schreibeAenderungen(uebernahmeAenderungen([plan()], [], {}, neueId));
    zeit += 500;
    await b.motor.schreibeAenderungen(uebernahmeAenderungen([plan()], [], {}, neueId));
    for (const x of [a, b, a]) await x.motor.synchronisiereJetzt();

    const einzeln = new SpeicherServer(() => zeit);
    await uebernimm(await geraet(einzeln, 'alex'), [plan()]);
    expect(schluessel(server)).toEqual(schluessel(einzeln));
    const gruppe = await gruppeVon(a);
    expect(gruppe).toHaveLength(1);
    expect(gruppe[0].feiertage).toHaveLength(plan().feiertage.length);
    expect(gruppe[0].bloecke).toHaveLength(plan().bloecke.length);
  });

  it('doppelte lokale IDs ergeben zwei Pläne, und ein zweiter Lauf bleibt bei zwei', async () => {
    const server = new SpeicherServer(() => zeit);
    const g = await geraet(server, 'alex');
    const lokal = [plan('a', 'Eins'), plan('a', 'Zwei')];
    await uebernimm(g, lokal);
    expect(await gruppeVon(g)).toHaveLength(2);
    const anzahl = server.eintraegeVon(GRUPPE).length;
    await uebernimm(g, lokal);
    expect(await gruppeVon(g)).toHaveLength(2);
    expect(server.eintraegeVon(GRUPPE)).toHaveLength(anzahl);
  });

  it('gleiche ID: ein neuerer Stand der Gruppe wird nicht überschrieben', async () => {
    const server = new SpeicherServer(() => zeit);
    const g = await geraet(server, 'alex');
    await uebernimm(g, [plan()]);
    const gruppe = (await gruppeVon(g))[0];
    zeit += 1000;
    await g.motor.aendere(gruppe, { ...gruppe, name: 'Neuer Name' });
    await g.motor.synchronisiereJetzt();
    zeit += 1000;
    await uebernimm(g, [plan()]);
    expect((await gruppeVon(g))[0].name).toBe('Neuer Name');
  });
});

describe('gleicher Name', () => {
  const zielMit = async (server: SpeicherServer) => {
    const g = await geraet(server, 'alex');
    const ziel = plan('ziel', 'Sommer');
    ziel.bloecke = ziel.bloecke.slice(0, 2);
    ziel.besondereTage = ziel.besondereTage.slice(0, 1);
    ziel.schulferien = ziel.schulferien.slice(0, 1);
    await uebernimm(g, [ziel]);
    return g;
  };
  const lokalerPlan = () => {
    const p = plan('lokal', 'Sommer');
    p.bloecke = plan().bloecke.slice(0, 4); // die ersten beiden gibt es im Ziel schon
    return p;
  };

  it('zusammenfuehren ergänzt nur fehlende Blöcke, besondere Tage und Ferien', async () => {
    const server = new SpeicherServer(() => zeit);
    const g = await zielMit(server);
    const vorher = (await gruppeVon(g))[0];
    await uebernimm(g, [lokalerPlan()], { lokal: 'zusammenfuehren' });
    const gruppe = await gruppeVon(g);
    expect(gruppe).toHaveLength(1);
    const ziel = gruppe[0];
    expect(ziel.id).toBe('ziel');
    expect(ziel.bloecke.map((b) => b.name).sort()).toEqual(
      plan()
        .bloecke.slice(0, 4)
        .map((b) => b.name)
        .sort(),
    );
    expect(ziel.besondereTage).toHaveLength(plan().besondereTage.length);
    expect(ziel.schulferien).toHaveLength(plan().schulferien.length);
    for (const b of vorher.bloecke) expect(ziel.bloecke.some((x) => x.id === b.id)).toBe(true);
    expect(ziel.feiertage).toHaveLength(vorher.feiertage.length);
  });

  it('zusammenfuehren ist idempotent, auch von zwei Geräten', async () => {
    const server = new SpeicherServer(() => zeit);
    const g = await zielMit(server);
    const b = await geraet(server, 'sam');
    await b.motor.synchronisiereJetzt();
    const wahl = { lokal: 'zusammenfuehren' } as const;
    // Beide ergänzen, ohne voneinander zu wissen
    await g.motor.schreibeAenderungen(uebernahmeAenderungen([lokalerPlan()], await gruppeVon(g), wahl, neueId));
    zeit += 500;
    await b.motor.schreibeAenderungen(uebernahmeAenderungen([lokalerPlan()], await gruppeVon(b), wahl, neueId));
    for (const x of [g, b, g]) await x.motor.synchronisiereJetzt();
    const nach = schluessel(server);
    await uebernimm(g, [lokalerPlan()], wahl);
    expect(schluessel(server)).toEqual(nach);
    expect((await gruppeVon(g))[0].bloecke).toHaveLength(4);
  });

  it('standardmäßig wird zusammengeführt', () => {
    const gruppe = [{ ...plan('ziel', 'Sommer'), bloecke: [] }];
    const a = uebernahmeAenderungen([lokalerPlan()], gruppe, {}, neueId);
    expect(a.every((x) => x.plan_id === 'ziel')).toBe(true);
    expect(a.filter((x) => x.typ === 'block')).toHaveLength(4);
  });

  it('eigener legt jedes Mal eine Kopie an', async () => {
    const server = new SpeicherServer(() => zeit);
    const g = await zielMit(server);
    await uebernimm(g, [lokalerPlan()], { lokal: 'eigener' });
    expect(await gruppeVon(g)).toHaveLength(2);
    await uebernimm(g, [lokalerPlan()], { lokal: 'eigener' });
    expect(await gruppeVon(g)).toHaveLength(3);
  });

  it('ueberspringen schreibt für diesen Plan nichts', async () => {
    const server = new SpeicherServer(() => zeit);
    const g = await zielMit(server);
    const anzahl = server.eintraegeVon(GRUPPE).length;
    await uebernimm(g, [lokalerPlan()], { lokal: 'ueberspringen' });
    expect(server.eintraegeVon(GRUPPE)).toHaveLength(anzahl);
  });
});

describe('Gast-Daten', () => {
  it('bleiben nach der Übernahme unverändert', async () => {
    const speicher = new BrowserSpeicher(`gast-test-${++nr}`);
    await speicher.save({ ...leererArbeitsbereich(), plaene: [plan('a', 'Eins'), plan('b', 'Zwei')], aktiverPlanId: 'a' });
    const vorher = structuredClone(await speicher.load());
    const server = new SpeicherServer(() => zeit);
    const g = await geraet(server, 'alex');
    await uebernimm(g, vorher!.ab.plaene);
    await uebernimm(g, vorher!.ab.plaene);
    expect(await speicher.load()).toEqual(vorher);
    expect(await gruppeVon(g)).toHaveLength(2);
  });
});
