import { planSchema } from '../lib/schema';
import { AUS, IMMER, PERSON_IDS, PLAN_SCHEMA, type Plan, type PersonId, type Status, type Wer } from '../lib/types';
import { eintragIdSchemas, eintragSchemas } from './eintragSchemas';
import type { Hlc } from './hlc';

export type EintragTyp = 'plan' | 'person' | 'variante' | 'block' | 'besonderer_tag' | 'ferien' | 'feiertag';

export interface Eintrag {
  plan_id: string;
  typ: EintragTyp;
  id: string;
  daten: Record<string, unknown>;
  zeiten: Record<string, Hlc>;
  geloescht: Hlc | null;
}

/** Feldänderung ohne Zeitstempel (aus diffPlan); Zeitstempel vergibt der Aufrufer per tick */
export interface Aenderung {
  plan_id: string;
  typ: EintragTyp;
  id: string;
  felder: Record<string, unknown>;
  loeschen?: true;
}

export const FELDER: Record<EintragTyp, readonly string[]> = {
  plan: ['name', 'bundesland', 'regionaleFeiertage', 'planungsjahr', 'farbeGemeinsam', 'variantenAktiv'],
  person: ['aktiv', 'name', 'farbe', 'anspruch', 'resturlaub', 'arbeitstage', 'heiligabend', 'silvester'],
  variante: ['name', 'beschreibung', 'startetLeer', 'pos'],
  block: ['name', 'variante', 'wer', 'von', 'bis', 'notiz', 'status_p1', 'status_p2', 'pos'],
  besonderer_tag: ['datum', 'name', 'jaehrlich', 'symbol', 'pos'],
  ferien: ['name', 'von', 'bis', 'pos'],
  feiertag: ['datum', 'name', 'pos'],
};

export function eintragsSchluessel(e: Pick<Eintrag, 'plan_id' | 'typ' | 'id'>): string {
  return `${e.plan_id}|${e.typ}|${e.id}`;
}

// ---------------------------------------------------------------------------
// Plan → Einträge
// ---------------------------------------------------------------------------

/** Ein Teil des Plans als Eintrag: alle Felder außer `pos`, dazu der Index in seiner Liste */
interface Teil {
  typ: EintragTyp;
  id: string;
  felder: Record<string, unknown>;
  /** nur bei Listen (Felder mit `pos`) */
  index?: number;
}

function auswahl(quelle: object, namen: readonly string[]): Record<string, unknown> {
  const q = quelle as Record<string, unknown>;
  return Object.fromEntries(namen.filter((n) => n !== 'pos').map((n) => [n, q[n]]));
}

/**
 * Alle Teile eines Plans. Feiertage ohne `id` bekommen eine neue ID über `vergibId`;
 * ist keine Funktion angegeben (alter Stand im Vergleich), werden sie übersprungen.
 */
function teileVon(plan: Plan, vergibId: (() => string) | null): Teil[] {
  const teile: Teil[] = [{ typ: 'plan', id: plan.id, felder: auswahl(plan, FELDER.plan) }];
  for (const p of plan.personen) {
    teile.push({ typ: 'person', id: p.id, felder: { aktiv: true, ...auswahl(p, FELDER.person.slice(1)) } });
  }
  plan.varianten.forEach((v, index) => teile.push({ typ: 'variante', id: v.id, felder: auswahl(v, FELDER.variante), index }));
  plan.bloecke.forEach((b, index) =>
    teile.push({
      typ: 'block',
      id: b.id,
      felder: {
        ...auswahl(b, FELDER.block),
        status_p1: b.status.p1 ?? null,
        status_p2: b.status.p2 ?? null,
      },
      index,
    }),
  );
  plan.besondereTage.forEach((t, index) =>
    teile.push({ typ: 'besonderer_tag', id: t.id, felder: auswahl(t, FELDER.besonderer_tag), index }),
  );
  plan.schulferien.forEach((f, index) => teile.push({ typ: 'ferien', id: f.id, felder: auswahl(f, FELDER.ferien), index }));
  plan.feiertage.forEach((f, index) => {
    const id = f.id ?? vergibId?.();
    if (id !== undefined) teile.push({ typ: 'feiertag', id, felder: auswahl(f, FELDER.feiertag), index });
  });
  return teile;
}

function alsNeu(planId: string, t: Teil): Aenderung {
  const felder = t.index === undefined ? t.felder : { ...t.felder, pos: t.index };
  return { plan_id: planId, typ: t.typ, id: t.id, felder };
}

/** Alle Felder aller Teile (für neue Pläne und die Übernahme eines lokalen Plans) */
export function zerlegePlan(plan: Plan, neueId: () => string): Aenderung[] {
  return teileVon(plan, neueId).map((t) => alsNeu(plan.id, t));
}

/** Tiefer Vergleich, unabhängig von der Reihenfolge der Schlüssel */
export function gleich(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => gleich((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * Unterschiede zwischen zwei Ständen desselben Plans. Listenelemente werden über die `id` zugeordnet.
 * Personen werden nie gelöscht, sondern über `aktiv: false` abgemeldet (p1/p2 sind feste IDs).
 */
export function diffPlan(alt: Plan, neu: Plan, neueId: () => string): Aenderung[] {
  const planId = neu.id;
  const altTeile = new Map(teileVon(alt, null).map((t) => [`${t.typ}|${t.id}`, t]));
  const neuTeile = teileVon(neu, neueId);
  const vorhanden = new Set<string>();
  const aenderungen: Aenderung[] = [];
  for (const t of neuTeile) {
    const k = `${t.typ}|${t.id}`;
    vorhanden.add(k);
    const a = altTeile.get(k);
    if (!a) {
      aenderungen.push(alsNeu(planId, t));
      continue;
    }
    const felder = Object.fromEntries(Object.entries(t.felder).filter(([n, w]) => !gleich(w, a.felder[n])));
    if (Object.keys(felder).length > 0) aenderungen.push({ plan_id: planId, typ: t.typ, id: t.id, felder });
  }
  for (const [k, a] of altTeile) {
    if (vorhanden.has(k) || a.typ === 'plan') continue;
    aenderungen.push(
      a.typ === 'person'
        ? { plan_id: planId, typ: 'person', id: a.id, felder: { aktiv: false } }
        : { plan_id: planId, typ: a.typ, id: a.id, felder: {}, loeschen: true },
    );
  }
  return aenderungen;
}

// ---------------------------------------------------------------------------
// Einträge → Pläne
// ---------------------------------------------------------------------------

export interface ZusammensetzErgebnis {
  plaene: Plan[];
  hinweise: string[];
}

type Geprueft = Record<string, unknown> & { pos?: number };

function nachPos(a: { id: string; daten: Geprueft }, b: { id: string; daten: Geprueft }): number {
  return (a.daten.pos ?? 0) - (b.daten.pos ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Aktive, gültige Einträge eines Plans nach Typ; `ungueltig` zählt die verworfenen */
function pruefeEintraege(eintraege: Eintrag[]) {
  const nachTyp = new Map<EintragTyp, { id: string; daten: Geprueft }[]>();
  let ungueltig = 0;
  for (const e of eintraege) {
    if (e.geloescht !== null) continue;
    // Unbekannter Typ (aus einer späteren Version): überspringen, nicht werfen
    if (!(e.typ in eintragSchemas)) continue;
    const daten = eintragSchemas[e.typ].safeParse(e.daten);
    if (!daten.success || !eintragIdSchemas[e.typ].safeParse(e.id).success) {
      ungueltig++;
      continue;
    }
    const liste = nachTyp.get(e.typ) ?? [];
    liste.push({ id: e.id, daten: daten.data as Geprueft });
    nachTyp.set(e.typ, liste);
  }
  const hole = (typ: EintragTyp) => (nachTyp.get(typ) ?? []).sort(nachPos);
  return { hole, ungueltig };
}

function ohne<T extends Record<string, unknown>>(daten: T, ...schluessel: string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(daten).filter(([k]) => !schluessel.includes(k)));
}

function setzeEinenPlanZusammen(
  planId: string,
  eintraege: Eintrag[],
  aktiveVariante: string | undefined,
): { plan: Plan | null; name: string; ungueltig: number } {
  const { hole, ungueltig } = pruefeEintraege(eintraege);
  const plandaten = hole('plan').find((e) => e.id === planId)?.daten;
  const name = typeof plandaten?.name === 'string' ? plandaten.name : planId;

  const personen = hole('person')
    .filter((e) => e.daten.aktiv === true)
    .sort((a, b) => PERSON_IDS.indexOf(a.id as PersonId) - PERSON_IDS.indexOf(b.id as PersonId))
    .map((e) => ({ id: e.id as PersonId, ...ohne(e.daten, 'aktiv') }));
  const varianten = hole('variante').map((e) => ({ id: e.id, ...ohne(e.daten, 'pos') }));
  if (!plandaten || !personen.some((p) => p.id === 'p1') || varianten.length === 0) {
    return { plan: null, name, ungueltig };
  }

  const personIds = new Set<string>(personen.map((p) => p.id));
  const variantenIds = new Set(varianten.map((v) => v.id));
  const bloecke = hole('block').map((e) => {
    const { status_p1, status_p2, pos: _pos, ...rest } = e.daten as Record<string, unknown>;
    const status: Partial<Record<PersonId, Status>> = {};
    if (personIds.has('p1') && status_p1) status.p1 = status_p1 as Status;
    if (personIds.has('p2') && status_p2) status.p2 = status_p2 as Status;
    const variante = rest.variante as string;
    const wer = rest.wer as Wer;
    return {
      id: e.id,
      ...rest,
      variante: variante === IMMER || variante === AUS || variantenIds.has(variante) ? variante : AUS,
      wer: wer === 'alle' || personIds.has(wer) ? wer : 'alle',
      status,
    };
  });

  const gewaehlt = varianten.find((v) => v.id === aktiveVariante) ?? varianten[0];
  const plan = {
    schema: PLAN_SCHEMA,
    id: planId,
    ...plandaten,
    personen,
    varianten,
    aktiveVariante: gewaehlt.id,
    feiertage: hole('feiertag').map((e) => ({ id: e.id, ...ohne(e.daten, 'pos') })),
    schulferien: hole('ferien').map((e) => ({ id: e.id, ...ohne(e.daten, 'pos') })),
    besondereTage: hole('besonderer_tag').map((e) => ({ id: e.id, ...ohne(e.daten, 'pos') })),
    bloecke,
  };
  const ergebnis = planSchema.safeParse(plan);
  return { plan: ergebnis.success ? (ergebnis.data as Plan) : null, name, ungueltig };
}

/**
 * Pläne aus Einträgen zusammensetzen. Gelöschte und ungültige Einträge fehlen, hängende Verweise
 * werden repariert, Unvollständiges wird mit einem Hinweis versteckt. Jeder Plan besteht `planSchema`.
 */
export function setzePlaeneZusammen(
  eintraege: Eintrag[],
  ansicht: Record<string, { aktiveVariante?: string }>,
): ZusammensetzErgebnis {
  const nachPlan = new Map<string, Eintrag[]>();
  for (const e of eintraege) nachPlan.set(e.plan_id, [...(nachPlan.get(e.plan_id) ?? []), e]);

  const plaene: Plan[] = [];
  const hinweise: string[] = [];
  for (const [planId, liste] of nachPlan) {
    // Gelöschte Pläne bleiben still verschwunden
    if (liste.some((e) => e.typ === 'plan' && e.id === planId && e.geloescht !== null)) continue;
    const r = setzeEinenPlanZusammen(planId, liste, ansicht[planId]?.aktiveVariante);
    if (!r.plan) {
      hinweise.push(`Plan „${r.name}“ ist noch unvollständig`);
      continue;
    }
    plaene.push(r.plan);
    if (r.ungueltig > 0) hinweise.push(`${r.ungueltig} Einträge in „${r.name}“ sind ungültig und werden nicht angezeigt`);
  }
  return { plaene, hinweise };
}
