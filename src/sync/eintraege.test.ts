import { describe, expect, it } from 'vitest';
import {
  entferneBlock,
  entfernePerson,
  fuegePersonHinzu,
  setzeBlockStatus,
  setzeOrtUndJahr,
} from '../lib/plan';
import { planSchema } from '../lib/schema';
import type { Plan } from '../lib/types';
import { erzeugeBackup } from '../speicher/arbeitsbereich';
import { testplan } from '../test/testplan';
import {
  diffPlan,
  eintragsSchluessel,
  FELDER,
  setzePlaeneZusammen,
  zerlegePlan,
  type Aenderung,
  type Eintrag,
} from './eintraege';
import type { Hlc } from './hlc';

const ZEIT: Hlc = '0000000000001:0000:aaaaaaaa';

let zaehlerNr = 0;
/** Neue IDs, über alle Aufrufe hinweg eindeutig */
function zaehler() {
  const nr = ++zaehlerNr;
  let n = 0;
  return () => `f${nr}-${++n}`;
}

/** Testplan, wie er aus Einträgen zusammengesetzt wird (Feiertage mit IDs) */
function testplanMitIds(): Plan {
  return setzePlaeneZusammen(zuEintraegen(zerlegePlan(testplan(), zaehler())), {}).plaene[0];
}

/** Änderungen zu Einträgen machen (Zeitstempel beliebig); gleiche Schlüssel werden zusammengeführt */
function zuEintraegen(aenderungen: Aenderung[], basis: Eintrag[] = []): Eintrag[] {
  const karte = new Map(basis.map((e) => [eintragsSchluessel(e), structuredClone(e)]));
  for (const a of aenderungen) {
    const k = eintragsSchluessel(a);
    const e = karte.get(k) ?? { plan_id: a.plan_id, typ: a.typ, id: a.id, daten: {}, zeiten: {}, geloescht: null };
    if (a.loeschen) e.geloescht = ZEIT;
    for (const [feld, wert] of Object.entries(a.felder)) {
      e.daten[feld] = wert;
      e.zeiten[feld] = ZEIT;
    }
    karte.set(k, e);
  }
  return [...karte.values()];
}

function ohneFeiertagsIds(p: Plan): Plan {
  return { ...p, feiertage: p.feiertage.map(({ id: _id, ...f }) => f) };
}

function finde(eintraege: Eintrag[], typ: Eintrag['typ'], id: string): Eintrag {
  const e = eintraege.find((x) => x.typ === typ && x.id === id);
  if (!e) throw new Error(`Eintrag ${typ}/${id} fehlt`);
  return e;
}

describe('Plan zerlegen und zusammensetzen', () => {
  it('unbekannte Eintragstypen (aus einer späteren Version) werden übersprungen, ohne zu werfen', () => {
    const plan = testplan();
    const eintraege = zuEintraegen(zerlegePlan(plan, zaehler()));
    const fremd = { plan_id: plan.id, typ: 'zukunft', id: 'z1', daten: { x: 1 }, zeiten: {}, geloescht: null } as unknown as Eintrag;
    const { plaene, hinweise } = setzePlaeneZusammen([...eintraege, fremd], {});
    expect(plaene).toHaveLength(1);
    expect(hinweise).toEqual([]);
    expect(ohneFeiertagsIds(plaene[0])).toEqual(plan);
  });

  it('rundreise ohne verlust', () => {
    const plan = testplan();
    const { plaene, hinweise } = setzePlaeneZusammen(zuEintraegen(zerlegePlan(plan, zaehler())), {
      [plan.id]: { aktiveVariante: 'A' },
    });
    expect(hinweise).toEqual([]);
    expect(plaene).toHaveLength(1);
    expect(planSchema.safeParse(plaene[0]).success).toBe(true);
    expect(ohneFeiertagsIds(plaene[0])).toEqual(plan);
    expect(plaene[0].feiertage.every((f) => typeof f.id === 'string')).toBe(true);
  });

  it('rundreise setzt aktive variante aus der ansicht, sonst die erste', () => {
    const plan = testplan();
    const eintraege = zuEintraegen(zerlegePlan(plan, zaehler()));
    expect(setzePlaeneZusammen(eintraege, { [plan.id]: { aktiveVariante: 'B' } }).plaene[0].aktiveVariante).toBe('B');
    expect(setzePlaeneZusammen(eintraege, { [plan.id]: { aktiveVariante: 'X' } }).plaene[0].aktiveVariante).toBe('A');
    expect(setzePlaeneZusammen(eintraege, {}).plaene[0].aktiveVariante).toBe('A');
  });

  it('zerlegt personen mit aktiv und setzt pos nur bei listen', () => {
    const a = zerlegePlan(testplan(), zaehler());
    const p1 = a.find((x) => x.typ === 'person' && x.id === 'p1')!;
    expect(p1.felder.aktiv).toBe(true);
    expect(p1.felder).not.toHaveProperty('pos');
    const b2 = a.find((x) => x.typ === 'block' && x.id === 'b2')!;
    expect(b2.felder.pos).toBe(1);
    expect(a.find((x) => x.typ === 'plan')).toMatchObject({ id: 'plan-test', plan_id: 'plan-test' });
    for (const x of a) {
      for (const k of Object.keys(x.felder)) expect(FELDER[x.typ]).toContain(k);
    }
  });

  it('diff erkennt genau ein feld', () => {
    const alt = testplanMitIds();
    const neu: Plan = { ...alt, bloecke: alt.bloecke.map((b) => (b.id === 'b1' ? { ...b, notiz: 'neu' } : b)) };
    expect(diffPlan(alt, neu, zaehler())).toEqual([
      { plan_id: 'plan-test', typ: 'block', id: 'b1', felder: { notiz: 'neu' } },
    ]);
  });

  it('diff statuswechsel', () => {
    const alt = testplanMitIds();
    const neu = setzeBlockStatus(alt, 'b1', 'p2', 'Beantragt');
    expect(diffPlan(alt, neu, zaehler())).toEqual([
      { plan_id: 'plan-test', typ: 'block', id: 'b1', felder: { status_p2: 'Beantragt' } },
    ]);
  });

  it('diff loeschen', () => {
    const alt = testplanMitIds();
    expect(diffPlan(alt, entferneBlock(alt, 'b3'), zaehler())).toEqual([
      { plan_id: 'plan-test', typ: 'block', id: 'b3', felder: {}, loeschen: true },
    ]);
  });

  it('diff neuer feiertag ohne id', () => {
    const alt = testplan();
    const mitIds = setzePlaeneZusammen(zuEintraegen(zerlegePlan(alt, zaehler())), {}).plaene[0];
    const neu: Plan = { ...mitIds, feiertage: [...mitIds.feiertage, { datum: '2027-07-07', name: 'Sondertag' }] };
    const d = diffPlan(mitIds, neu, () => 'neue-id');
    expect(d).toEqual([
      {
        plan_id: 'plan-test',
        typ: 'feiertag',
        id: 'neue-id',
        felder: { datum: '2027-07-07', name: 'Sondertag', pos: mitIds.feiertage.length },
      },
    ]);
  });

  it('diff unveraendert', () => {
    const alt = testplanMitIds();
    expect(diffPlan(alt, structuredClone(alt), zaehler())).toEqual([]);
  });

  it('diff: feiertage ohne id (z. B. nach Jahreswechsel) ersetzen die alten', () => {
    const alt = testplanMitIds();
    const neu = setzeOrtUndJahr(alt, 'NW', 2028);
    const d = diffPlan(alt, neu, zaehler());
    const loeschungen = d.filter((x) => x.typ === 'feiertag' && x.loeschen);
    expect(loeschungen).toHaveLength(alt.feiertage.length);
    expect(d.filter((x) => x.typ === 'feiertag' && !x.loeschen)).toHaveLength(neu.feiertage.length);
    expect(d.find((x) => x.typ === 'plan')?.felder).toEqual({ planungsjahr: 2028 });
  });

  it('diff: person entfernen setzt aktiv false statt zu loeschen', () => {
    const alt = testplan();
    const d = diffPlan(alt, entfernePerson(alt, 'p2'), zaehler());
    expect(d).toContainEqual({ plan_id: 'plan-test', typ: 'person', id: 'p2', felder: { aktiv: false } });
    expect(d.some((x) => x.typ === 'person' && x.loeschen)).toBe(false);
  });

  it('diff: person wieder hinzufuegen setzt alle felder mit aktiv true', () => {
    const eins = entfernePerson(testplan(), 'p2');
    const zwei = fuegePersonHinzu(eins, 'Sam');
    const d = diffPlan(eins, zwei, zaehler());
    const p2 = d.find((x) => x.typ === 'person' && x.id === 'p2')!;
    expect(Object.keys(p2.felder).sort()).toEqual([...FELDER.person].sort());
    expect(p2.felder.aktiv).toBe(true);
    expect(p2.felder.name).toBe('Sam');
  });

  it('person entfernen und wieder hinzufuegen: zusammengesetzt stimmt', () => {
    const alt = testplan();
    let eintraege = zuEintraegen(zerlegePlan(alt, zaehler()));
    const eins = entfernePerson(alt, 'p2');
    eintraege = zuEintraegen(diffPlan(alt, eins, zaehler()), eintraege);
    const r1 = setzePlaeneZusammen(eintraege, {});
    expect(r1.plaene[0].personen.map((p) => p.id)).toEqual(['p1']);
    expect(planSchema.safeParse(r1.plaene[0]).success).toBe(true);
    const zwei = fuegePersonHinzu(eins, 'Sam');
    eintraege = zuEintraegen(diffPlan(eins, zwei, zaehler()), eintraege);
    const r2 = setzePlaeneZusammen(eintraege, {});
    expect(r2.plaene[0].personen.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(r2.plaene[0].personen[1].name).toBe('Sam');
    expect(planSchema.safeParse(r2.plaene[0]).success).toBe(true);
  });

  it('haengende variante wird geparkt', () => {
    const plan = testplan();
    const eintraege = zuEintraegen(zerlegePlan(plan, zaehler()));
    finde(eintraege, 'variante', 'A').geloescht = ZEIT; // b3, b4 verweisen auf A
    finde(eintraege, 'block', 'b5').daten.variante = 'gibt-es-nicht';
    finde(eintraege, 'person', 'p2').daten.aktiv = false;
    const { plaene, hinweise } = setzePlaeneZusammen(eintraege, { [plan.id]: { aktiveVariante: 'A' } });
    expect(hinweise).toEqual([]);
    const p = plaene[0];
    expect(planSchema.safeParse(p).success).toBe(true);
    expect(p.varianten.map((v) => v.id)).toEqual(['B', 'C', 'D']);
    expect(p.aktiveVariante).toBe('B');
    for (const id of ['b3', 'b4', 'b5']) expect(p.bloecke.find((b) => b.id === id)?.variante).toBe('Aus');
    expect(p.bloecke.every((b) => !('p2' in b.status))).toBe(true);
  });

  it('haengende person: block bekommt wer alle', () => {
    const plan = testplan();
    const eintraege = zuEintraegen(zerlegePlan(plan, zaehler()));
    finde(eintraege, 'block', 'b1').daten.wer = 'p2';
    finde(eintraege, 'person', 'p2').daten.aktiv = false;
    const { plaene } = setzePlaeneZusammen(eintraege, {});
    expect(plaene[0].bloecke.find((b) => b.id === 'b1')?.wer).toBe('alle');
    expect(planSchema.safeParse(plaene[0]).success).toBe(true);
  });

  it('unvollstaendiger plan wird versteckt', () => {
    const plan = testplan();
    const eintraege = zuEintraegen(zerlegePlan(plan, zaehler()));
    finde(eintraege, 'person', 'p1').daten.aktiv = false;
    const r = setzePlaeneZusammen(eintraege, {});
    expect(r.plaene).toEqual([]);
    expect(r.hinweise).toEqual(['Plan „Testplan 2027“ ist noch unvollständig']);

    const ohneVarianten = zuEintraegen(zerlegePlan(plan, zaehler()));
    for (const e of ohneVarianten) if (e.typ === 'variante') e.geloescht = ZEIT;
    expect(setzePlaeneZusammen(ohneVarianten, {}).plaene).toEqual([]);

    const ohnePlanEintrag = zuEintraegen(zerlegePlan(plan, zaehler())).filter((e) => e.typ !== 'plan');
    expect(setzePlaeneZusammen(ohnePlanEintrag, {}).plaene).toEqual([]);
  });

  it('ungueltiger eintrag wird weggelassen, plan bleibt', () => {
    const plan = testplan();
    const eintraege = zuEintraegen(zerlegePlan(plan, zaehler()));
    finde(eintraege, 'block', 'b2').daten.von = 'kein-datum';
    const r = setzePlaeneZusammen(eintraege, {});
    expect(r.hinweise).toEqual(['1 Einträge in „Testplan 2027“ sind ungültig und werden nicht angezeigt']);
    expect(r.plaene).toHaveLength(1);
    expect(r.plaene[0].bloecke.some((b) => b.id === 'b2')).toBe(false);
    expect(r.plaene[0].bloecke).toHaveLength(plan.bloecke.length - 1);
    expect(planSchema.safeParse(r.plaene[0]).success).toBe(true);
  });

  it('unbekannte felder in daten werden ignoriert', () => {
    const plan = testplan();
    const eintraege = zuEintraegen(zerlegePlan(plan, zaehler()));
    finde(eintraege, 'block', 'b1').daten.zukunft = 'neues Feld';
    finde(eintraege, 'plan', plan.id).daten.irgendwas = 1;
    const r = setzePlaeneZusammen(eintraege, { [plan.id]: { aktiveVariante: 'A' } });
    expect(r.hinweise).toEqual([]);
    expect(ohneFeiertagsIds(r.plaene[0])).toEqual(plan);
  });

  it('sortiert nach pos, danach nach id', () => {
    const plan = testplan();
    const eintraege = zuEintraegen(zerlegePlan(plan, zaehler()));
    finde(eintraege, 'block', 'b1').daten.pos = 99;
    finde(eintraege, 'block', 'b2').daten.pos = 5;
    finde(eintraege, 'block', 'b3').daten.pos = 5;
    const ids = setzePlaeneZusammen(eintraege, {}).plaene[0].bloecke.map((b) => b.id);
    expect(ids.slice(-1)).toEqual(['b1']);
    expect(ids.indexOf('b2')).toBeLessThan(ids.indexOf('b3'));
  });

  it('export ohne feiertags-ids', () => {
    const plan = setzePlaeneZusammen(zuEintraegen(zerlegePlan(testplan(), zaehler())), {}).plaene[0];
    expect(plan.feiertage[0].id).toBeDefined();
    const datei = erzeugeBackup([plan]);
    expect(datei.plaene[0].feiertage.length).toBe(plan.feiertage.length);
    for (const f of datei.plaene[0].feiertage) expect(f).not.toHaveProperty('id');
  });
});
