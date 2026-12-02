import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aktualisiereBlock } from '../lib/plan';
import type { Plan } from '../lib/types';
import { eintragsSchluessel } from '../sync/eintraege';
import { LokaleSyncDb } from '../sync/lokaleDb';
import { SyncMotor } from '../sync/syncMotor';
import { SpeicherServer } from '../sync/transport';
import { testplan } from '../test/testplan';
import { SyncPlanAktionen } from './syncPlanAktionen';

const GRUPPE = 'g1';
let nr = 0;
const offene: SyncPlanAktionen[] = [];

/** Gerät „Alex“: lokale DB, Motor (nicht gestartet, also ohne Takt) und die Aktionen */
async function gestartet(abmelden = vi.fn()) {
  const server = new SpeicherServer();
  const userId = `alex-${++nr}`;
  const db = await LokaleSyncDb.oeffne(userId);
  const motor = new SyncMotor({ db, transport: server.transportFuer(userId, [GRUPPE]), gruppeId: GRUPPE });
  const a = new SyncPlanAktionen({ db, motor, userId, abmelden });
  offene.push(a);
  await a.lade();
  return { a, db, motor, userId, abmelden, server };
}

/** Plan anlegen und warten, bis er aus der DB zusammengesetzt ist */
async function mitPlan() {
  const g = await gestartet();
  g.a.legePlanAn(testplan());
  await g.a.fertig();
  return g;
}

afterEach(() => {
  while (offene.length) offene.pop()!.beende();
});

describe('SyncPlanAktionen', () => {
  it('ist ohne Daten bereit und hat keinen Plan', async () => {
    const { a } = await gestartet();
    expect(a.stand.bereit).toBe(true);
    expect(a.stand.plan).toBeNull();
    expect(a.stand.plaene).toEqual([]);
  });

  it('legePlanAn legt neue IDs an (auch für Feiertage) und aktiviert den Plan', async () => {
    const { a, db } = await gestartet();
    const vorlage = testplan();
    expect(vorlage.feiertage.every((f) => f.id === undefined)).toBe(true);
    a.legePlanAn(vorlage);
    await a.fertig();
    const plan = a.stand.plan!;
    expect(plan.id).not.toBe(vorlage.id);
    expect(plan.name).toBe(vorlage.name);
    expect(plan.feiertage.length).toBe(vorlage.feiertage.length);
    expect(plan.feiertage.every((f) => typeof f.id === 'string')).toBe(true);
    expect((await db.meta()).aktiverPlanId).toBe(plan.id);
  });

  it('aendere aktualisiert sofort und legt genau eine Ausgangszeile an', async () => {
    const { a, db } = await mitPlan();
    const vorher = (await db.ausgang()).length;
    a.aendere((p) => aktualisiereBlock(p, 'b1', { notiz: 'Mit Sonnencreme' }));
    // sofort, noch bevor etwas geschrieben wurde
    expect(a.stand.plan!.bloecke.find((b) => b.id === 'b1')!.notiz).toBe('Mit Sonnencreme');
    await a.fertig();
    const neu = (await db.ausgang()).slice(vorher);
    expect(neu).toHaveLength(1);
    expect(eintragsSchluessel(neu[0].schreibung)).toBe(`${a.stand.plan!.id}|block|b1`);
    expect(a.stand.plan!.bloecke.find((b) => b.id === 'b1')!.notiz).toBe('Mit Sonnencreme');
  });

  it('mehrere schnelle Änderungen hintereinander ergeben je eine Zeile und keine doppelten Feiertage', async () => {
    const { a, db } = await mitPlan();
    const vorher = (await db.ausgang()).length;
    const feiertage = a.stand.plan!.feiertage.length;
    a.aendere((p) => aktualisiereBlock(p, 'b1', { notiz: 'eins' }));
    a.aendere((p) => aktualisiereBlock(p, 'b2', { notiz: 'zwei' }));
    await a.fertig();
    expect((await db.ausgang()).length - vorher).toBe(2);
    expect(a.stand.plan!.feiertage).toHaveLength(feiertage);
  });

  it('der Wechsel der aktiven Variante erzeugt keine Ausgangszeile, wird aber gemerkt', async () => {
    const { a, db } = await mitPlan();
    const vorher = (await db.ausgang()).length;
    a.aendere((p) => ({ ...p, aktiveVariante: 'B' }));
    expect(a.stand.plan!.aktiveVariante).toBe('B');
    await a.fertig();
    expect((await db.ausgang()).length).toBe(vorher);
    const id = a.stand.plan!.id;
    expect((await db.meta()).ansicht[id]).toEqual({ aktiveVariante: 'B' });
    // nach dem Neuaufbau aus der DB bleibt die Variante
    await a.lade();
    expect(a.stand.plan!.aktiveVariante).toBe('B');
  });

  it('Variante und Blockänderung in einem Schritt: nur der Block geht in den Ausgang', async () => {
    const { a, db } = await mitPlan();
    const vorher = (await db.ausgang()).length;
    a.aendere((p) => ({ ...aktualisiereBlock(p, 'b1', { notiz: 'x' }), aktiveVariante: 'C' }));
    await a.fertig();
    expect((await db.ausgang()).length - vorher).toBe(1);
  });

  it('importiere legt neue IDs an, auch wenn die ID schon vorhanden ist, und ignoriert die Art', async () => {
    const { a } = await mitPlan();
    const bestehend = a.stand.plan!;
    const fremd: Plan = { ...structuredClone(bestehend), name: 'Alex Import' };
    a.importiere([fremd], 'ersetzen');
    await a.fertig();
    expect(a.stand.plaene).toHaveLength(2);
    expect(new Set(a.allePlaene().map((p) => p.id)).size).toBe(2);
    expect(a.allePlaene().find((p) => p.id === bestehend.id)).toEqual(bestehend);
    expect(a.stand.plan!.name).toBe('Alex Import');
    expect(a.stand.plan!.id).not.toBe(bestehend.id);
  });

  it('duplizierePlan legt eine Kopie mit neuer ID an', async () => {
    const { a } = await mitPlan();
    const id = a.stand.plan!.id;
    a.duplizierePlan(id);
    await a.fertig();
    expect(a.stand.plaene).toHaveLength(2);
    expect(a.stand.plan!.id).not.toBe(id);
    expect(a.stand.plan!.name).toBe('Testplan 2027 (Kopie)');
  });

  it('loeschePlan blendet den Plan aus und wählt den nächsten', async () => {
    const { a, motor } = await mitPlan();
    const erster = a.stand.plan!.id;
    a.duplizierePlan(erster);
    await a.fertig();
    const zweiter = a.stand.plan!.id;
    const loesche = vi.spyOn(motor, 'loescheEintraegeVonPlan');
    a.loeschePlan(zweiter);
    expect(a.stand.plaene.map((p) => p.id)).toEqual([erster]);
    await a.fertig();
    expect(loesche).toHaveBeenCalledWith(zweiter);
    expect(a.stand.plan!.id).toBe(erster);
    // auch nach dem Neuaufbau aus der DB bleibt er weg
    await a.lade();
    expect(a.stand.plaene.map((p) => p.id)).toEqual([erster]);
  });

  it('wechslePlan merkt den aktiven Plan in meta, ohne Ausgang', async () => {
    const { a, db } = await mitPlan();
    const erster = a.stand.plan!.id;
    a.duplizierePlan(erster);
    await a.fertig();
    const vorher = (await db.ausgang()).length;
    a.wechslePlan(erster);
    expect(a.stand.plan!.id).toBe(erster);
    await a.fertig();
    expect((await db.meta()).aktiverPlanId).toBe(erster);
    expect((await db.ausgang()).length).toBe(vorher);
    await a.lade();
    expect(a.stand.plan!.id).toBe(erster);
  });

  it('merkeBackup speichert den Zeitpunkt in meta', async () => {
    const { a, db } = await mitPlan();
    expect(a.stand.letztesBackup).toBeNull();
    a.merkeBackup();
    await a.fertig();
    expect(a.stand.letztesBackup).not.toBeNull();
    expect((await db.meta()).letztesBackup).toBe(a.stand.letztesBackup);
  });

  it('leitet den Status aus dem Sync-Zustand ab', async () => {
    const { a } = await gestartet();
    a.setzeSyncZustand({ art: 'synchron', letzter: 'x' });
    expect(a.stand.status).toBe('gespeichert');
    a.setzeSyncZustand({ art: 'laeuft' });
    expect(a.stand.status).toBe('speichert');
    a.setzeSyncZustand({ art: 'offline', wartend: 2 });
    expect(a.stand.status).toBe('offline');
    a.setzeSyncZustand({ art: 'fehler', grund: 'server', text: 'kaputt', wartend: 0 });
    expect(a.stand.status).toBe('fehler');
    expect(a.stand.hinweis).toContain('kaputt');
  });

  it('lädt nach beiDaten neu, wenn die DB von außen verändert wurde (z. B. durch Sam)', async () => {
    const { a, db } = await mitPlan();
    const beobachtet = a.beobachte();
    const alt = a.stand.plan!;
    // Eine zweite Motor-Instanz schreibt in dieselbe DB und meldet Daten, wie ein anderer Tab
    const anderer = new SyncMotor({ db, transport: new SpeicherServer().transportFuer('sam', [GRUPPE]), gruppeId: GRUPPE });
    await anderer.aendere(alt, aktualisiereBlock(alt, 'b1', { notiz: 'von Sam' }));
    await a.lade();
    expect(a.stand.plan!.bloecke.find((b) => b.id === 'b1')!.notiz).toBe('von Sam');
    beobachtet();
  });

  it('loescheAlles löscht die lokale DB und meldet ab', async () => {
    const abmelden = vi.fn();
    const { a, userId } = await gestartet(abmelden);
    a.legePlanAn(testplan());
    await a.fertig();
    await a.loescheAlles();
    expect(abmelden).toHaveBeenCalledOnce();
    const neu = await LokaleSyncDb.oeffne(userId);
    expect(await neu.alleEintraege()).toEqual([]);
    neu.schliesse();
  });
});
