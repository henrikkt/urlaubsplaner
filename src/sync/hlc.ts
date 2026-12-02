// Hybride logische Uhr (HLC): Zeitstempel für jedes Feld beim Abgleich.
// Format fester Breite, damit der Zeichenvergleich (TypeScript und Postgres)
// der zeitlichen Reihenfolge entspricht: "<ms 13 Stellen>:<zähler 4 Stellen>:<gerät 8 Zeichen>".

export type Hlc = string;

export interface HlcZustand {
  ms: number;
  zaehler: number;
  geraet: string;
}

const HLC_MUSTER = /^\d{13}:\d{4}:[a-z0-9]{8}$/;
const GERAET_MUSTER = /^[a-z0-9]{8}$/;
const MAX_ZAEHLER = 9999;
const MAX_MS = 9_999_999_999_999;
const ZEICHEN = 'abcdefghijklmnopqrstuvwxyz0123456789';

export function neueGeraeteId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let id = '';
  for (const b of bytes) id += ZEICHEN[b % ZEICHEN.length];
  return id;
}

function formatiere(ms: number, zaehler: number, geraet: string): Hlc {
  return `${String(ms).padStart(13, '0')}:${String(zaehler).padStart(4, '0')}:${geraet}`;
}

function pruefeZeit(wert: number, name: string): void {
  if (!Number.isSafeInteger(wert) || wert < 0 || wert > MAX_MS) {
    throw new Error(`Ungültige ${name} für die Uhr: ${wert}`);
  }
}

export function tick(z: HlcZustand, jetzt: number): { z: HlcZustand; hlc: Hlc } {
  if (!GERAET_MUSTER.test(z.geraet)) {
    throw new Error(`Ungültige Geräte-ID für die Uhr: "${z.geraet}"`);
  }
  pruefeZeit(jetzt, 'Zeit (jetzt)');
  let ms = Math.max(z.ms, jetzt);
  let zaehler = ms === z.ms ? z.zaehler + 1 : 0;
  if (zaehler > MAX_ZAEHLER) {
    ms += 1;
    zaehler = 0;
  }
  if (ms > MAX_MS) throw new Error('Die Uhr hat den Wertebereich überschritten.');
  return { z: { ms, zaehler, geraet: z.geraet }, hlc: formatiere(ms, zaehler, z.geraet) };
}

export function empfange(z: HlcZustand, fremd: Hlc | number, jetzt: number): HlcZustand {
  pruefeZeit(jetzt, 'Zeit (jetzt)');
  if (typeof fremd === 'string') {
    if (!istHlc(fremd)) throw new Error(`Ungültiger Zeitstempel: "${fremd}"`);
  } else {
    pruefeZeit(fremd, 'Serverzeit');
  }
  const fremdMs = typeof fremd === 'number' ? fremd : hlcMs(fremd);
  const fremdZaehler = typeof fremd === 'number' ? 0 : Number(fremd.slice(14, 18));
  const kandidaten: Array<[number, number]> = [
    [z.ms, z.zaehler],
    [fremdMs, fremdZaehler],
    [jetzt, 0],
  ];
  let [ms, zaehler] = kandidaten[0];
  for (const [m, c] of kandidaten) {
    if (m > ms || (m === ms && c > zaehler)) {
      ms = m;
      zaehler = c;
    }
  }
  return { ms, zaehler, geraet: z.geraet };
}

export function vergleiche(a: Hlc, b: Hlc): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function hlcMs(h: Hlc): number {
  return Number(h.slice(0, 13));
}

export function istHlc(s: unknown): s is Hlc {
  return typeof s === 'string' && HLC_MUSTER.test(s);
}
