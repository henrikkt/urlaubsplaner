import { describe, expect, it } from 'vitest';
import type { Eintrag } from './eintraege';
import { istHlc, type Hlc } from './hlc';
import { fuehreZusammen, type Schreibung } from './zusammenfuehren';
import faelleRoh from './zusammenfuehren-faelle.json';

interface Fall {
  name: string;
  vorher: Eintrag | null;
  schreibung: Schreibung;
  nachher: Eintrag;
}
const faelle = faelleRoh as unknown as Fall[];

describe('fuehreZusammen: gemeinsame Testfaelle', () => {
  it('hat mindestens 10 Faelle mit gueltigen Zeitstempeln', () => {
    expect(faelle.length).toBeGreaterThanOrEqual(10);
    for (const f of faelle) {
      const alle = [
        ...Object.values(f.schreibung.zeiten),
        ...Object.values(f.vorher?.zeiten ?? {}),
        ...Object.values(f.nachher.zeiten),
        f.schreibung.geloescht,
        f.vorher?.geloescht ?? null,
        f.nachher.geloescht,
      ].filter((z): z is Hlc => z !== null);
      for (const z of alle) expect(istHlc(z), `${f.name}: ${z}`).toBe(true);
    }
  });

  for (const f of faelle) {
    it(f.name, () => {
      expect(fuehreZusammen(f.vorher ?? undefined, f.schreibung)).toEqual(f.nachher);
    });
  }
});

describe('fuehreZusammen: Regeln', () => {
  it('veraendert die Eingaben nicht', () => {
    const f = faelle.find((x) => x.vorher !== null && x.name.startsWith('spaeteres Feld'))!;
    const vorher = structuredClone(f.vorher);
    const s = structuredClone(f.schreibung);
    fuehreZusammen(f.vorher ?? undefined, f.schreibung);
    expect(f.vorher).toEqual(vorher);
    expect(f.schreibung).toEqual(s);
    const neu = faelle[0];
    const s2 = structuredClone(neu.schreibung);
    const r = fuehreZusammen(undefined, neu.schreibung);
    expect(neu.schreibung).toEqual(s2);
    expect(r.daten).not.toBe(neu.schreibung.daten);
    expect(r.zeiten).not.toBe(neu.schreibung.zeiten);
  });
});

// ---------------------------------------------------------------------------
// Eigenschaftspruefung mit festem Seed
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FELDER = ['name', 'notiz', 'status_p1'] as const;
const GERAETE = ['geraeta1', 'geraetb1'] as const;

function hlc(ms: number, geraet: string): Hlc {
  return `${String(ms).padStart(13, '0')}:0000:${geraet}`;
}

function zufallsFolge(zufall: () => number): Schreibung[] {
  const anzahl = 2 + Math.floor(zufall() * 7);
  const folge: Schreibung[] = [];
  // Je Geraet strikt steigende, eindeutige Zeiten; ms-Werte zwischen den Geraeten duerfen gleich sein
  const zaehler = [1_700_000_000_000, 1_700_000_000_000];
  for (let i = 0; i < anzahl; i++) {
    const g = zufall() < 0.5 ? 0 : 1;
    zaehler[g] += 1 + Math.floor(zufall() * 3);
    const zeit = hlc(zaehler[g], GERAETE[g]);
    const daten: Record<string, unknown> = {};
    const zeiten: Record<string, Hlc> = {};
    for (const f of FELDER) {
      if (zufall() < 0.5) {
        daten[f] = `${f}-${g}-${i}`;
        zeiten[f] = zeit;
      }
    }
    folge.push({
      gruppe_id: 'gruppe-1',
      plan_id: 'plan-alex-1',
      typ: 'block',
      id: 'block-sommer-1',
      daten,
      zeiten,
      geloescht: zufall() < 0.2 ? zeit : null,
    });
  }
  return folge;
}

function mische<T>(liste: T[], zufall: () => number): T[] {
  const a = [...liste];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(zufall() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function wendeAn(folge: Schreibung[]): Eintrag | undefined {
  return folge.reduce<Eintrag | undefined>((e, s) => fuehreZusammen(e, s), undefined);
}

describe('fuehreZusammen: Eigenschaften (200 zufaellige Folgen, fester Seed)', () => {
  it('jede Reihenfolge ergibt denselben Endzustand, doppeltes Anwenden aendert nichts', () => {
    const zufall = mulberry32(20261202);
    for (let lauf = 0; lauf < 200; lauf++) {
      const folge = zufallsFolge(zufall);
      const erwartet = wendeAn(folge);
      for (let k = 0; k < 4; k++) {
        expect(wendeAn(mische(folge, zufall)), `Lauf ${lauf}`).toEqual(erwartet);
      }
      // jede Schreibung ein zweites Mal
      const doppelt = folge.flatMap((s) => [s, s]);
      expect(wendeAn(doppelt), `Lauf ${lauf} doppelt`).toEqual(erwartet);
      for (const s of folge) {
        expect(fuehreZusammen(erwartet, s), `Lauf ${lauf} idempotent`).toEqual(erwartet);
      }
    }
  });
});
