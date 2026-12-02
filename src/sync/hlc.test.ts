import { describe, expect, it } from 'vitest';
import {
  empfange,
  hlcMs,
  istHlc,
  neueGeraeteId,
  tick,
  vergleiche,
  type HlcZustand,
} from './hlc';

const start: HlcZustand = { ms: 0, zaehler: 0, geraet: 'abcd1234' };

describe('neueGeraeteId', () => {
  it('liefert 8 Zeichen aus [a-z0-9]', () => {
    for (let i = 0; i < 50; i++) expect(neueGeraeteId()).toMatch(/^[a-z0-9]{8}$/);
  });
});

describe('tick', () => {
  it('erzeugt gültige, streng steigende Werte bei gleichem jetzt', () => {
    let z = start;
    let letzter = '';
    for (let i = 0; i < 5; i++) {
      const r = tick(z, 1_700_000_000_000);
      expect(istHlc(r.hlc)).toBe(true);
      expect(r.hlc > letzter).toBe(true);
      letzter = r.hlc;
      z = r.z;
    }
    expect(z.zaehler).toBe(4);
  });

  it('bleibt steigend, wenn die Uhr zurückspringt', () => {
    const a = tick(start, 1_700_000_005_000);
    const b = tick(a.z, 1_700_000_000_000);
    expect(b.hlc > a.hlc).toBe(true);
    expect(b.z.ms).toBe(1_700_000_005_000);
  });

  it('setzt den Zähler zurück, wenn die Zeit vorrückt', () => {
    const a = tick(start, 1_700_000_000_000);
    const b = tick(a.z, 1_700_000_000_001);
    expect(b.z.zaehler).toBe(0);
    expect(b.hlc > a.hlc).toBe(true);
  });

  it('erhöht bei Zählerüberlauf ms um 1', () => {
    const z: HlcZustand = { ms: 1_700_000_000_000, zaehler: 9999, geraet: 'abcd1234' };
    const r = tick(z, 1_700_000_000_000);
    expect(r.z.ms).toBe(1_700_000_000_001);
    expect(r.z.zaehler).toBe(0);
    expect(r.hlc > '1700000000000:9999:abcd1234').toBe(true);
  });

  it('wirft bei ungültiger Geräte-ID', () => {
    expect(() => tick({ ms: 0, zaehler: 0, geraet: 'X' }, 1)).toThrow(/Ger/);
  });
});

describe('empfange', () => {
  it('macht den nächsten tick größer als ein fremder, späterer Wert', () => {
    const fremd = '1800000000000:0007:zzzzzzzz';
    const z = empfange(start, fremd, 1_700_000_000_000);
    expect(z.geraet).toBe('abcd1234');
    const r = tick(z, 1_700_000_000_000);
    expect(r.hlc > fremd).toBe(true);
  });

  it('übernimmt Serverzeit als Zahl mit Zähler 0', () => {
    const z = empfange(start, 1_900_000_000_000, 1_700_000_000_000);
    expect(z.ms).toBe(1_900_000_000_000);
    expect(z.zaehler).toBe(0);
  });

  it('behält den eigenen Stand, wenn er größer ist', () => {
    const eigen: HlcZustand = { ms: 1_800_000_000_000, zaehler: 5, geraet: 'abcd1234' };
    const z = empfange(eigen, '1700000000000:0001:zzzzzzzz', 1_600_000_000_000);
    expect(z).toEqual(eigen);
  });

  it('übernimmt jetzt, wenn es am größten ist', () => {
    const z = empfange(start, '1700000000000:0001:zzzzzzzz', 1_750_000_000_000);
    expect(z).toEqual({ ms: 1_750_000_000_000, zaehler: 0, geraet: 'abcd1234' });
  });
});

describe('vergleiche, hlcMs, istHlc', () => {
  it('stimmt mit dem Zeichenkettenvergleich überein', () => {
    const a = '1700000000000:0001:aaaaaaaa';
    const b = '1700000000000:0002:aaaaaaaa';
    expect(vergleiche(a, b)).toBe(-1);
    expect(vergleiche(b, a)).toBe(1);
    expect(vergleiche(a, a)).toBe(0);
  });

  it('hlcMs liest die ersten 13 Ziffern', () => {
    expect(hlcMs('1700000000123:0001:aaaaaaaa')).toBe(1_700_000_000_123);
  });

  it('istHlc lehnt Ungültiges ab', () => {
    expect(istHlc('1:1:x')).toBe(false);
    expect(istHlc(42)).toBe(false);
    expect(istHlc('1700000000000:0001:AAAAAAAA')).toBe(false);
    expect(istHlc('1700000000000:0001:aaaaaaaa')).toBe(true);
  });
});

describe('Eingabeprüfung', () => {
  const MAX = 9_999_999_999_999;

  it('tick lehnt ungültiges jetzt ab', () => {
    expect(() => tick(start, NaN)).toThrow(/jetzt/i);
    expect(() => tick(start, -1)).toThrow(/jetzt/i);
    expect(() => tick(start, MAX + 1)).toThrow(/jetzt/i);
    expect(() => tick(start, 1.5)).toThrow(/jetzt/i);
  });

  it('tick wirft, wenn ms über 13 Stellen wüchse', () => {
    const z: HlcZustand = { ms: MAX, zaehler: 9999, geraet: 'abcd1234' };
    expect(() => tick(z, 1)).toThrow();
  });

  it('empfange lehnt ungültiges jetzt ab', () => {
    expect(() => empfange(start, 1, NaN)).toThrow(/jetzt/i);
    expect(() => empfange(start, 1, -1)).toThrow(/jetzt/i);
    expect(() => empfange(start, 1, MAX + 1)).toThrow(/jetzt/i);
  });

  it('empfange lehnt ungültige Zeichenketten ab', () => {
    expect(() => empfange(start, '1800000000000:xxxx:abcdefgh', 1)).toThrow(/Zeitstempel/);
    expect(() => empfange(start, 'kaputt', 1)).toThrow(/Zeitstempel/);
  });

  it('empfange lehnt ungültige Serverzeiten ab', () => {
    expect(() => empfange(start, NaN, 1)).toThrow(/Serverzeit/);
    expect(() => empfange(start, -5, 1)).toThrow(/Serverzeit/);
    expect(() => empfange(start, MAX + 1, 1)).toThrow(/Serverzeit/);
    expect(() => empfange(start, 1.5, 1)).toThrow(/Serverzeit/);
  });

  it('fremder Zähler 9999 führt beim nächsten tick zu ms+1 und Zähler 0', () => {
    const fremd = '1800000000000:9999:zzzzzzzz';
    const z = empfange(start, fremd, 1_700_000_000_000);
    const r = tick(z, 1_700_000_000_000);
    expect(r.z.ms).toBe(1_800_000_000_001);
    expect(r.z.zaehler).toBe(0);
    expect(r.hlc > fremd).toBe(true);
  });
});
