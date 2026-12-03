// Übernahme lokaler Gast-Pläne in den gemeinsamen Plan (Spec 6.6). Reine Funktionen, die lokalen
// Pläne werden nie verändert.
//
// Wiederholbar ohne Doppelte: Alles, was sonst zufällig wäre, wird aus dem Inhalt abgeleitet.
//  - Feiertage ohne `id` (so liegen sie im Gast-Modus) bekommen eine feste ID aus Plan-ID, Datum und Name.
//  - Ein zweiter Plan mit derselben ID innerhalb der lokalen Pläne bekommt `<id>-2`, `-3` … (wie beim Laden
//    im Gast-Modus), also bei jedem Lauf dieselbe ID.
//  - Beim Zusammenführen bekommen ergänzte Blöcke, besondere Tage und Ferien feste IDs aus ihrem Inhalt;
//    zwei Geräte, die gleichzeitig ergänzen, erzeugen so dieselben Einträge, die der Abgleich zusammenführt.
//  - Pläne mit gleicher ID bekommen nur Einträge, die die Gruppe noch nicht hat; Vorhandenes bleibt unberührt
//    (der Stand der Gruppe gewinnt), ein zweiter Lauf schreibt nichts mehr.
// Absichtlich NICHT wiederholbar ist nur „eigener Plan“: Das ist eine Kopie mit neuer ID, bei jedem Lauf.

import { duplizierePlan } from '../lib/plan';
import type { Plan } from '../lib/types';
import { gleich, zerlegePlan, type Aenderung, type Eintrag } from './eintraege';

export type Konfliktwahl = 'zusammenfuehren' | 'eigener' | 'ueberspringen';

export interface UebernahmeVorschau {
  planId: string;
  name: string;
  jahr: number;
  art: 'neu' | 'gleiche-id' | 'gleicher-name';
  zielPlanId?: string;
  /** nur bei `gleiche-id`: bestehende Einträge oder Felder des Plans unterscheiden sich von der Gruppe */
  weichtAb?: boolean;
  /** nur bei `gleiche-id`: so viele Einträge kämen neu dazu */
  anzahlNeu?: number;
}

/** Kurzer, fester Hash (cyrb53), nur zum Ableiten von IDs, nicht zur Sicherheit */
function hash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Feste ID aus dem Inhalt; gleicher Inhalt ein zweites Mal im selben Plan bekommt eine Nummer dazu */
function festeId(vorsatz: string, teile: string[], gesehen: Map<string, number>): string {
  const basis = `${vorsatz}-${hash(teile.join('\u0001'))}`;
  const n = (gesehen.get(basis) ?? 0) + 1;
  gesehen.set(basis, n);
  return n === 1 ? basis : `${basis}-${n}`;
}

/** Lokale Pläne mit eindeutigen IDs: der zweite Plan mit gleicher ID wird zur Kopie `<id>-2` */
function eindeutig(lokal: Plan[]): Plan[] {
  const belegt = new Set<string>();
  return lokal.map((p) => {
    if (!belegt.has(p.id)) {
      belegt.add(p.id);
      return p;
    }
    let n = 2;
    while (belegt.has(`${p.id}-${n}`) || lokal.some((x) => x.id === `${p.id}-${n}`)) n++;
    const id = `${p.id}-${n}`;
    belegt.add(id);
    return { ...duplizierePlan(p), id };
  });
}

/** Feiertage ohne `id` bekommen eine feste (aus Plan-ID, Datum, Name); vorhandene IDs bleiben */
function mitFestenFeiertagsIds(plan: Plan): Plan {
  if (plan.feiertage.every((f) => f.id !== undefined)) return plan;
  const gesehen = new Map<string, number>();
  return {
    ...plan,
    feiertage: plan.feiertage.map((f) => (f.id === undefined ? { ...f, id: festeId('f', [plan.id, f.datum, f.name], gesehen) } : f)),
  };
}

/**
 * Ein lokaler Plan, dessen ID in der Gruppe gelöscht ist (Löschmarke am Plan-Eintrag), darf nicht mit der alten
 * ID zurückkehren, sonst bliebe er unsichtbar. Er wird als Kopie mit fester neuer ID <id>-neu übernommen
 * (bei jedem Lauf dieselbe ID, ein zweiter Lauf ergänzt also nichts).
 */
function ohneGeloeschteIds(lokal: Plan[], gruppe: Plan[], eintraege: Eintrag[]): Plan[] {
  const geloescht = new Set(eintraege.filter((e) => e.typ === 'plan' && e.geloescht !== null).map((e) => e.plan_id));
  return lokal.map((p) => (geloescht.has(p.id) && !gruppe.some((g) => g.id === p.id) ? { ...p, id: p.id + '-neu' } : p));
}

function zielFuer(p: Plan, gruppe: Plan[]): Pick<UebernahmeVorschau, 'art' | 'zielPlanId'> {
  if (gruppe.some((g) => g.id === p.id)) return { art: 'gleiche-id', zielPlanId: p.id };
  const gleichName = gruppe.find((g) => g.name === p.name && g.planungsjahr === p.planungsjahr);
  return gleichName ? { art: 'gleicher-name', zielPlanId: gleichName.id } : { art: 'neu' };
}

/**
 * Was mit jedem lokalen Plan passieren würde (für den Dialog). `planId` ist die ID nach der Entdopplung.
 * `eintraege` sind die rohen Einträge der Gruppe samt Löschmarken (damit Gelöschtes nicht als neu zählt).
 */
export function vorschau(lokal: Plan[], gruppe: Plan[], eintraege: Eintrag[] = []): UebernahmeVorschau[] {
  return ohneGeloeschteIds(eindeutig(lokal), gruppe, eintraege).map((p) => {
    const z = zielFuer(p, gruppe);
    const basis = { planId: p.id, name: p.name, jahr: p.planungsjahr, ...z };
    if (z.art !== 'gleiche-id') return basis;
    const bestehend = gruppe.find((g) => g.id === p.id)!;
    return {
      ...basis,
      weichtAb: weichtAb(mitFestenFeiertagsIds(p), bestehend),
      anzahlNeu: nurFehlendes(zerlegePlan(mitFestenFeiertagsIds(p), () => 'unbenutzt'), bestehend, eintraege).length,
    };
  });
}

// undefined und null gelten als gleich; Objekte unabhängig von der Schlüsselreihenfolge
const gleicherWert = (a: unknown, b: unknown) => gleich(a ?? null, b ?? null);

/** Unterscheiden sich Felder (außer der Reihenfolge) bestehender Einträge, die beide Seiten haben? */
function weichtAb(lokal: Plan, gruppe: Plan): boolean {
  const alt = new Map(zerlegePlan(mitFestenFeiertagsIds(gruppe), () => 'unbenutzt').map((a) => [`${a.typ}|${a.id}`, a]));
  return zerlegePlan(lokal, () => 'unbenutzt').some((a) => {
    const g = alt.get(`${a.typ}|${a.id}`);
    return g !== undefined && Object.entries(a.felder).some(([f, w]) => f !== 'pos' && !gleicherWert(w, g.felder[f]));
  });
}

/**
 * Gleiche Plan-ID: nur Einträge, die die Gruppe noch nicht hat, weder mit derselben ID (auch gelöscht, laut
 * rohen Einträgen) noch mit gleichem Inhalt (wie beim Zusammenführen; Feiertage der Gruppe können andere IDs haben).
 * Was es dort schon gibt, bleibt unberührt, damit ein älterer Gast-Stand nie einen neueren Stand der Gruppe
 * überschreibt. Einträge, die in der Gruppe gelöscht wurden, bleiben gelöscht.
 */
function nurFehlendes(aenderungen: Aenderung[], gruppenPlan: Plan, eintraege: Eintrag[]): Aenderung[] {
  const bekannt = new Set(zerlegePlan(mitFestenFeiertagsIds(gruppenPlan), () => 'unbenutzt').map((a) => `${a.typ}|${a.id}`));
  for (const e of eintraege) if (e.plan_id === gruppenPlan.id) bekannt.add(`${e.typ}|${e.id}`);
  const inhalt = new Set([
    ...gruppenPlan.feiertage.map((f) => `feiertag|${f.datum}|${f.name}`),
    ...gruppenPlan.bloecke.map((x) => `block|${x.von}|${x.bis}|${x.wer}|${x.name}`),
    ...gruppenPlan.besondereTage.map((t) => `besonderer_tag|${t.datum}|${t.name}`),
    ...gruppenPlan.schulferien.map((f) => `ferien|${f.von}|${f.bis}`),
  ]);
  const inhaltsSchluessel = (a: Aenderung): string | null => {
    const f = a.felder;
    if (a.typ === 'feiertag' || a.typ === 'besonderer_tag') return `${a.typ}|${f.datum}|${f.name}`;
    if (a.typ === 'block') return `block|${f.von}|${f.bis}|${f.wer}|${f.name}`;
    if (a.typ === 'ferien') return `ferien|${f.von}|${f.bis}`;
    return null;
  };
  return aenderungen.filter((a) => {
    if (bekannt.has(`${a.typ}|${a.id}`)) return false;
    const k = inhaltsSchluessel(a);
    return k === null || !inhalt.has(k);
  });
}

/** Nur die Teile des lokalen Plans, die der Zielplan noch nicht hat, mit festen IDs */
function ergaenze(lokal: Plan, ziel: Plan): Aenderung[] {
  const planId = ziel.id;
  const aenderungen: Aenderung[] = [];
  const gesehen = new Map<string, number>();
  const variante = (v: string) => {
    if (v === 'Immer' || v === 'Aus' || ziel.varianten.some((x) => x.id === v)) return v;
    const nachName = ziel.varianten.find((x) => x.name === lokal.varianten.find((l) => l.id === v)?.name);
    return nachName?.id ?? 'Aus';
  };

  let pos = ziel.bloecke.length;
  const vorhandeneBloecke = [...ziel.bloecke];
  for (const b of lokal.bloecke) {
    if (vorhandeneBloecke.some((x) => x.von === b.von && x.bis === b.bis && x.wer === b.wer && x.name === b.name)) continue;
    vorhandeneBloecke.push(b);
    aenderungen.push({
      plan_id: planId,
      typ: 'block',
      id: festeId('b', [planId, b.von, b.bis, b.wer, b.name], gesehen),
      felder: {
        name: b.name,
        variante: variante(b.variante),
        wer: b.wer,
        von: b.von,
        bis: b.bis,
        notiz: b.notiz,
        status_p1: b.status.p1 ?? null,
        status_p2: b.status.p2 ?? null,
        pos: pos++,
      },
    });
  }

  pos = ziel.besondereTage.length;
  const tage = [...ziel.besondereTage];
  for (const t of lokal.besondereTage) {
    if (tage.some((x) => x.datum === t.datum && x.name === t.name)) continue;
    tage.push(t);
    aenderungen.push({
      plan_id: planId,
      typ: 'besonderer_tag',
      id: festeId('t', [planId, t.datum, t.name], gesehen),
      felder: { datum: t.datum, name: t.name, jaehrlich: t.jaehrlich, symbol: t.symbol, pos: pos++ },
    });
  }

  pos = ziel.schulferien.length;
  const ferien = [...ziel.schulferien];
  for (const f of lokal.schulferien) {
    if (ferien.some((x) => x.von === f.von && x.bis === f.bis)) continue;
    ferien.push(f);
    aenderungen.push({
      plan_id: planId,
      typ: 'ferien',
      id: festeId('s', [planId, f.von, f.bis], gesehen),
      felder: { name: f.name, von: f.von, bis: f.bis, pos: pos++ },
    });
  }
  return aenderungen;
}

/**
 * Änderungen für die Übernahme. `wahl` ist pro (entdoppelter) Plan-ID; ohne Eintrag werden neue Pläne und
 * Pläne mit gleicher ID übernommen und bei gleichem Namen zusammengeführt. `ueberspringen` gilt für jeden Plan.
 * `neueId` wird nur für „eigener Plan“ gebraucht (Kopie mit neuer ID und neuen Feiertags-IDs).
 */
export function uebernahmeAenderungen(
  lokal: Plan[],
  gruppe: Plan[],
  wahl: Record<string, Konfliktwahl>,
  neueId: () => string,
  eintraege: Eintrag[] = [],
): Aenderung[] {
  const aenderungen: Aenderung[] = [];
  for (const p of ohneGeloeschteIds(eindeutig(lokal), gruppe, eintraege)) {
    const w = wahl[p.id];
    if (w === 'ueberspringen') continue;
    const ziel = zielFuer(p, gruppe);
    if (ziel.art === 'neu') {
      aenderungen.push(...zerlegePlan(mitFestenFeiertagsIds(p), neueId));
    } else if (w === 'eigener') {
      const kopie = { ...duplizierePlan(p), id: neueId() };
      aenderungen.push(...zerlegePlan({ ...kopie, feiertage: kopie.feiertage.map((f) => ({ ...f, id: neueId() })) }, neueId));
    } else if (ziel.art === 'gleiche-id') {
      const bestehend = gruppe.find((g) => g.id === p.id)!;
      aenderungen.push(...nurFehlendes(zerlegePlan(mitFestenFeiertagsIds(p), neueId), bestehend, eintraege));
    } else {
      aenderungen.push(...ergaenze(p, gruppe.find((g) => g.id === ziel.zielPlanId)!));
    }
  }
  return aenderungen;
}
