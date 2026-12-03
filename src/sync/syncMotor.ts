// Abgleich-Motor: sendet den Ausgang, holt Neues vom Server und führt es lokal zusammen.
// Alle Änderungen an Uhr und Ausgang laufen unter einer Sperre (im Prozess hintereinander und,
// wenn der Browser es kann, über alle Tabs), damit nie zwei Zeitstempel gleich sind.

import { neueId } from '../lib/plan';
import type { Plan } from '../lib/types';
import { diffPlan, eintragsSchluessel, zerlegePlan, type Aenderung, type Eintrag } from './eintraege';
import { eintragIdSchemas, eintragSchemas } from './eintragSchemas';
import { empfange, hlcMs, tick, type Hlc } from './hlc';
import type { AusgangsEintrag, LokaleSyncDb } from './lokaleDb';
import { GRUND_ZUKUNFT, TransportFehler, type SyncTransport } from './transport';
import { fuehreZusammen, type Schreibung } from './zusammenfuehren';

export type SyncZustand =
  | { art: 'synchron'; letzter: string }
  | { art: 'laeuft' }
  | { art: 'offline'; wartend: number }
  | { art: 'fehler'; grund: 'anmeldung' | 'abgelehnt' | 'uhr' | 'server'; text: string; wartend: number };

const SENDE_PAKET = 500;
const ABRUF_PAKET = 1000;
const ENTPRELLEN_MS = 300;
const TAKT_MS = 60_000;
const WARTEZEIT_START_MS = 2000;
const WARTEZEIT_MAX_MS = 60_000;
const UHR_TOLERANZ_MS = 5 * 60_000;
const VERSATZ_SCHWELLE_MS = 1000;
const TAG_MS = 86_400_000;
const KANAL = 'urlaubsplaner-sync';

const istSichtbar = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';

/** Prüft den zusammengeführten Eintrag; liefert den Grund oder null, wenn er gültig ist */
function pruefeEintrag(e: Eintrag): string | null {
  if (e.geloescht !== null || !(e.typ in eintragSchemas)) return null;
  const idOk = eintragIdSchemas[e.typ].safeParse(e.id);
  const daten = eintragSchemas[e.typ].safeParse(e.daten);
  const probleme = [
    ...(idOk.success ? [] : idOk.error.issues.map((i) => `id: ${i.message}`)),
    ...(daten.success ? [] : daten.error.issues.map((i) => `${i.path.join('.') || 'daten'}: ${i.message}`)),
  ];
  return probleme.length > 0 ? `ungültig: ${probleme.join('; ')}` : null;
}

export class SyncMotor {
  private readonly db: LokaleSyncDb;
  private readonly transport: SyncTransport;
  private readonly gruppeId: string;
  private readonly jetzt: () => number;

  private zustandWert: SyncZustand = { art: 'laeuft' };
  private readonly zustandHoerer = new Set<(z: SyncZustand) => void>();
  private readonly datenHoerer = new Set<() => void>();

  private gestartet = false;
  private kette: Promise<unknown> = Promise.resolve();
  private aktuell: Promise<void> | null = null;
  private nachlauf = false;
  private fehlerAnzahl = 0;
  private uhrText: string | null = null;

  private entprellTimer: ReturnType<typeof setTimeout> | null = null;
  private wiederholTimer: ReturnType<typeof setTimeout> | null = null;
  private taktTimer: ReturnType<typeof setInterval> | null = null;
  private abmelden: (() => void) | null = null;
  private kanal: BroadcastChannel | null = null;
  private abraeumen: (() => void) | null = null;

  constructor(o: { db: LokaleSyncDb; transport: SyncTransport; gruppeId: string; jetzt?: () => number }) {
    this.db = o.db;
    this.transport = o.transport;
    this.gruppeId = o.gruppeId;
    this.jetzt = o.jetzt ?? Date.now;
  }

  get zustand(): SyncZustand {
    return this.zustandWert;
  }

  beiZustand(fn: (z: SyncZustand) => void): () => void {
    this.zustandHoerer.add(fn);
    return () => this.zustandHoerer.delete(fn);
  }

  beiDaten(fn: () => void): () => void {
    this.datenHoerer.add(fn);
    return () => this.datenHoerer.delete(fn);
  }

  // -------------------------------------------------------------------------
  // Lebenslauf
  // -------------------------------------------------------------------------

  start(): void {
    if (this.gestartet) return;
    this.gestartet = true;
    this.abmelden = this.transport.beiAenderung(this.gruppeId, () => this.anstossen());
    this.taktTimer = setInterval(() => {
      if (istSichtbar()) this.starteLauf();
    }, TAKT_MS);

    const beiOnline = () => this.starteLauf();
    const beiSichtbar = () => {
      if (istSichtbar()) this.starteLauf();
    };
    const entfernen: (() => void)[] = [];
    if (typeof window !== 'undefined') {
      window.addEventListener('online', beiOnline);
      entfernen.push(() => window.removeEventListener('online', beiOnline));
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', beiSichtbar);
      entfernen.push(() => document.removeEventListener('visibilitychange', beiSichtbar));
    }
    if (typeof BroadcastChannel !== 'undefined') {
      const kanal = new BroadcastChannel(KANAL);
      kanal.onmessage = (e: MessageEvent) => {
        if ((e.data as { art?: string } | null)?.art === 'daten') this.meldeDaten(false);
      };
      this.kanal = kanal;
      entfernen.push(() => {
        kanal.close();
        this.kanal = null;
      });
    }
    this.abraeumen = () => entfernen.forEach((f) => f());
    this.starteLauf();
  }

  stop(): void {
    this.gestartet = false;
    this.abmelden?.();
    this.abmelden = null;
    this.abraeumen?.();
    this.abraeumen = null;
    if (this.taktTimer) clearInterval(this.taktTimer);
    if (this.entprellTimer) clearTimeout(this.entprellTimer);
    if (this.wiederholTimer) clearTimeout(this.wiederholTimer);
    this.taktTimer = this.entprellTimer = this.wiederholTimer = null;
  }

  /** Abgleich nach 300 ms, mehrere Anstöße werden gebündelt (wirkt nur zwischen `start` und `stop`) */
  anstossen(): void {
    if (!this.gestartet) return;
    if (this.entprellTimer) clearTimeout(this.entprellTimer);
    this.entprellTimer = setTimeout(() => {
      this.entprellTimer = null;
      this.starteLauf();
    }, ENTPRELLEN_MS);
  }

  private starteLauf(): void {
    if (this.gestartet) void this.synchronisiereJetzt();
  }

  // -------------------------------------------------------------------------
  // Änderungen aus der Oberfläche
  // -------------------------------------------------------------------------

  /** Plan vorher/nachher → Änderungen → Zeitstempel → lokal anwenden und in den Ausgang legen */
  async aendere(alt: Plan | null, neu: Plan): Promise<void> {
    // Feiertage ohne ID bekommen hier zufällige IDs. Feste IDs aus Plan-ID, Datum und Name wären zwar
    // deterministisch (kein Doppelt bei gleichzeitigem Bundeslandwechsel zweier Geräte), aber Gelöschtes
    // bleibt beim Zusammenführen gelöscht: Ein später wieder angelegter Feiertag mit gleichem Datum und
    // Namen (zurück gewechseltes Bundesland, Neujahr in beiden Ländern) bliebe für immer unsichtbar.
    // Darum bewusst zufällig. Die Übernahme lokaler Pläne nutzt feste IDs, weil dort nichts gelöscht wird.
    const neueFeiertagsId = () => neueId('f');
    const aenderungen = alt ? diffPlan(alt, neu, neueFeiertagsId) : zerlegePlan(neu, neueFeiertagsId);
    await this.schreibeAenderungen(aenderungen);
  }

  /** Eine fertige Liste von Änderungen schreiben (z. B. die Übernahme lokaler Pläne), mit Zeitstempeln und Ausgang */
  async schreibeAenderungen(aenderungen: Aenderung[]): Promise<void> {
    if (aenderungen.length === 0) return;
    await this.sperre(() => this.schreibeLokal(aenderungen));
    this.meldeDaten(true);
    await this.setzeRuhezustand();
    this.anstossen();
  }

  /**
   * Verwirft abgelehnte Ausgangszeilen: Die lokalen Einträge dazu fallen weg, der Serverstand gilt.
   * Danach wird sofort abgeglichen und alles neu geholt. Liefert die Zahl der verworfenen Zeilen.
   */
  async verwirfAbgelehnte(): Promise<number> {
    const n = await this.sperre(() => this.db.verwirfAbgelehnte());
    if (n === 0) return 0;
    this.meldeDaten(true);
    await this.setzeRuhezustand();
    await this.synchronisiereJetzt();
    return n;
  }

  /** Markiert den Eintrag vom Typ „plan“ als gelöscht (Pläne ohne aktiven Planeintrag verschwinden) */
  async loescheEintraegeVonPlan(planId: string): Promise<void> {
    await this.sperre(() =>
      this.schreibeLokal([{ plan_id: planId, typ: 'plan', id: planId, felder: {}, loeschen: true }]),
    );
    this.meldeDaten(true);
    await this.setzeRuhezustand();
    this.anstossen();
  }

  /**
   * Zeitstempel vergeben, jeden geänderten Eintrag prüfen und alles in EINER Transaktion anwenden
   * und in den Ausgang legen. Ungültige Einträge landen als „abgelehnt“ im Ausgang und werden nie gesendet.
   */
  private async schreibeLokal(aenderungen: Aenderung[]): Promise<void> {
    const meta = await this.db.meta();
    let z = meta.hlc;
    const jetztServer = this.jetzt() + meta.serverVersatz;
    const schreibungen: Schreibung[] = aenderungen.map((a) => {
      const t = tick(z, jetztServer);
      z = t.z;
      return {
        gruppe_id: this.gruppeId,
        plan_id: a.plan_id,
        typ: a.typ,
        id: a.id,
        daten: { ...a.felder },
        zeiten: Object.fromEntries(Object.keys(a.felder).map((f) => [f, t.hlc])),
        geloescht: a.loeschen ? t.hlc : null,
      };
    });
    // Erst die Uhr sichern: nach einem Absturz gehen höchstens Zeitstempel verloren, nie doppelte
    await this.db.setzeMeta({ hlc: z });

    const stand = new Map((await this.db.alleEintraege()).map((e) => [eintragsSchluessel(e), e]));
    const abgelehnteZeilen = new Map<string, AusgangsEintrag[]>();
    for (const zeile of await this.db.ausgang()) {
      if (zeile.abgelehnt === undefined) continue;
      const k = eintragsSchluessel(zeile.schreibung);
      abgelehnteZeilen.set(k, [...(abgelehnteZeilen.get(k) ?? []), zeile]);
    }

    const zeilen: Schreibung[] = [];
    const gruende: (string | undefined)[] = [];
    const entferneNrs: number[] = [];
    for (const s of schreibungen) {
      const k = eintragsSchluessel(s);
      const zusammen = fuehreZusammen(stand.get(k), s);
      stand.set(k, zusammen);
      let zeile = s;
      const alte = abgelehnteZeilen.get(k);
      if (alte) {
        // Frühere abgelehnte Zeilen desselben Eintrags werden ersetzt. Ihre Felder gehen mit dem
        // aktuellen lokalen Stand (samt Zeitstempeln) in die neue Zeile, damit nichts verloren geht.
        const felder = [...new Set([...Object.keys(s.zeiten), ...alte.flatMap((a) => Object.keys(a.schreibung.zeiten))])];
        zeile = {
          ...s,
          daten: Object.fromEntries(felder.map((f) => [f, zusammen.daten[f] ?? null])),
          zeiten: Object.fromEntries(felder.filter((f) => zusammen.zeiten[f]).map((f) => [f, zusammen.zeiten[f]])),
          geloescht: zusammen.geloescht,
        };
        entferneNrs.push(...alte.flatMap((a) => (a.nr === undefined ? [] : [a.nr])));
        abgelehnteZeilen.delete(k);
      }
      zeilen.push(zeile);
      gruende.push(pruefeEintrag(zusammen) ?? undefined);
    }
    await this.db.wendeAn(zeilen, true, { abgelehnt: gruende, entferneNrs });
  }

  // -------------------------------------------------------------------------
  // Abgleich
  // -------------------------------------------------------------------------

  /** Läuft schon ein Abgleich, folgt genau ein weiterer Durchgang danach (nie zwei gleichzeitig) */
  synchronisiereJetzt(): Promise<void> {
    if (this.aktuell) {
      this.nachlauf = true;
      return this.aktuell;
    }
    const lauf = (async () => {
      try {
        do {
          this.nachlauf = false;
          await this.mitSperre(`urlaubsplaner-sync-${this.gruppeId}`, () => this.einLauf());
        } while (this.nachlauf);
      } finally {
        this.aktuell = null;
      }
    })();
    this.aktuell = lauf;
    return lauf;
  }

  private async einLauf(): Promise<void> {
    this.setzeZustand({ art: 'laeuft' });
    try {
      await this.sende();
      await this.hole();
      this.fehlerAnzahl = 0;
      if (this.wiederholTimer) clearTimeout(this.wiederholTimer);
      this.wiederholTimer = null;
      const letzter = new Date(this.jetzt()).toISOString();
      await this.db.setzeMeta({ letzterAbgleich: letzter });
      await this.setzeRuhezustand(letzter);
      this.kanal?.postMessage({ art: 'daten' });
    } catch (fehler) {
      await this.beiFehler(fehler);
    }
  }

  private async sende(): Promise<void> {
    for (;;) {
      const offen = (await this.db.ausgang()).filter((z) => z.abgelehnt === undefined);
      if (offen.length === 0) return;
      const paket = offen.slice(0, SENDE_PAKET);
      const antwort = await this.transport.schreibe(paket.map((z) => z.schreibung));
      await this.sperre(async () => {
        // Versatz zur Serverzeit lernen; alle neuen Zeitstempel richten sich danach (nie in der Zukunft)
        const meta = await this.db.meta();
        const gelernt = antwort.serverzeit - this.jetzt();
        const versatz = Math.abs(gelernt - meta.serverVersatz) > VERSATZ_SCHWELLE_MS ? gelernt : meta.serverVersatz;
        await this.db.setzeMeta({
          serverVersatz: versatz,
          hlc: empfange(meta.hlc, antwort.serverzeit, this.jetzt() + versatz),
        });
      });

      const abweichung = Math.abs(antwort.serverzeit - this.jetzt());
      this.uhrText =
        abweichung > UHR_TOLERANZ_MS
          ? `Die Uhr dieses Geräts weicht um etwa ${Math.round(abweichung / 60_000)} Minuten von der Serverzeit ab. Bitte Datum und Uhrzeit prüfen.`
          : null;

      const grund = new Map(antwort.abgelehnt.map((a) => [a.index, a.grund]));
      const angenommen: number[] = [];
      const wegenUhr: AusgangsEintrag[] = [];
      for (const [i, zeile] of paket.entries()) {
        const g = grund.get(i);
        if (zeile.nr === undefined) continue;
        if (g === undefined) angenommen.push(zeile.nr);
        else if (g === GRUND_ZUKUNFT) wegenUhr.push(zeile);
        else await this.db.markiereAbgelehnt(zeile.nr, g);
      }
      await this.db.entferneAusAusgang(angenommen);
      if (wegenUhr.length > 0) await this.wiederholeWegenUhr(wegenUhr, antwort.serverzeit);
    }
  }

  /**
   * Zeitstempel lagen mehr als 24 h in der Zukunft. Die Uhr wird auf die Serverzeit gesetzt, aber nie
   * unter einen Zeitstempel, den der Server schon angenommen hat. Die Zeilen gehen einmal mit neuen
   * Zeitstempeln erneut raus. Nach der Annahme werden auch die lokalen Einträge umgestempelt: Der Server
   * hat die alten Zeitstempel abgelehnt, also hat kein anderes Gerät sie je gesehen.
   */
  private async wiederholeWegenUhr(zeilen: AusgangsEintrag[], serverzeit: number): Promise<void> {
    const neu = await this.sperre(async () => {
      const meta = await this.db.meta();
      const grenze = serverzeit + TAG_MS;
      let hoechster: Hlc | null = null;
      for (const e of await this.db.alleEintraege()) {
        for (const h of [...Object.values(e.zeiten), ...(e.geloescht ? [e.geloescht] : [])]) {
          if (hlcMs(h) <= grenze && (hoechster === null || h > hoechster)) hoechster = h;
        }
      }
      let z = empfange({ ms: 0, zaehler: 0, geraet: meta.geraet }, hoechster ?? serverzeit, serverzeit);
      const liste = zeilen.map((zeile) => {
        const t = tick(z, serverzeit);
        z = t.z;
        const s = zeile.schreibung;
        const schreibung: Schreibung = {
          ...s,
          zeiten: Object.fromEntries(Object.keys(s.zeiten).map((f) => [f, t.hlc])),
          geloescht: s.geloescht === null ? null : t.hlc,
        };
        return { nr: zeile.nr as number, alt: s, s: schreibung };
      });
      return { liste, z };
    });
    const antwort = await this.transport.schreibe(neu.liste.map((x) => x.s));
    const grund = new Map(antwort.abgelehnt.map((a) => [a.index, a.grund]));
    const angenommen = neu.liste.filter((_, i) => !grund.has(i));
    // Bekannter Randfall: Zeilen, die nicht in `angenommen` sind (aus anderem Grund abgelehnt), behalten ihren
    // Zukunftsstempel, und ihre Felder verlieren lokal gegen den eigenen Stempel, wenn dieselbe Stelle neu
    // geändert wird. Das tritt nur bei einer Uhr auf, die mehr als 24 h falsch geht, und eine solche Zeile ist
    // ohnehin abgelehnt (der Nutzer kann sie verwerfen). Ein Eingriff in fremde Stempel birgt mehr Risiko für
    // die Zusammenführung als der Randfall kostet, darum bleibt es bei dieser Dokumentation.
    // Die gesenkte Uhr erst jetzt sichern, wo der Server die neuen Zeitstempel angenommen hat.
    // Scheitert das Senden, bleibt die Uhr oben, und Änderungen daran haben nie einen kleineren Stempel.
    await this.sperre(async () => {
      await this.db.setzeMeta({ hlc: neu.z });
      await this.db.ueberschreibeZeiten(angenommen.map((x) => ({ alt: x.alt, neu: x.s })));
    });
    await this.db.entferneAusAusgang(angenommen.map((x) => x.nr));
    for (const [i, x] of neu.liste.entries()) {
      const g = grund.get(i);
      if (g !== undefined) await this.db.markiereAbgelehnt(x.nr, g);
    }
    this.uhrText ??= 'Die Uhr dieses Geräts geht stark falsch. Bitte Datum und Uhrzeit prüfen.';
  }

  /** Holt in Schleifen zu 1000 ab dem Merkpunkt, führt zusammen und zieht die Uhr nach */
  private async hole(): Promise<void> {
    for (;;) {
      const meta = await this.db.meta();
      const zeilen = await this.transport.hole(this.gruppeId, meta.merkpunkt, ABRUF_PAKET);
      if (zeilen.length === 0) return;
      let hoechster: Hlc | null = null;
      let seqMax = meta.merkpunkt;
      const schreibungen: Schreibung[] = zeilen.map((z) => {
        seqMax = Math.max(seqMax, z.seq);
        for (const h of [...Object.values(z.zeiten), ...(z.geloescht ? [z.geloescht] : [])]) {
          if (hoechster === null || h > hoechster) hoechster = h;
        }
        return {
          gruppe_id: this.gruppeId,
          plan_id: z.plan_id,
          typ: z.typ,
          id: z.id,
          daten: z.daten,
          zeiten: z.zeiten,
          geloescht: z.geloescht,
        };
      });
      await this.db.wendeAn(schreibungen, false);
      const fremd = hoechster as Hlc | null;
      await this.sperre(async () => {
        const jetztMeta = await this.db.meta();
        await this.db.setzeMeta({
          merkpunkt: seqMax,
          hlc: fremd ? empfange(jetztMeta.hlc, fremd, this.jetzt() + jetztMeta.serverVersatz) : jetztMeta.hlc,
        });
      });
      this.meldeDaten(false);
      if (zeilen.length < ABRUF_PAKET) return;
    }
  }

  // -------------------------------------------------------------------------
  // Zustand
  // -------------------------------------------------------------------------

  private setzeZustand(z: SyncZustand): void {
    this.zustandWert = z;
    for (const fn of this.zustandHoerer) fn(z);
  }

  private async zaehleAusgang(): Promise<{ wartend: number; abgelehnt: AusgangsEintrag[] }> {
    const ausgang = await this.db.ausgang();
    return {
      wartend: ausgang.filter((z) => z.abgelehnt === undefined).length,
      abgelehnt: ausgang.filter((z) => z.abgelehnt !== undefined),
    };
  }

  /** Zustand ohne laufenden Abgleich: abgelehnte Zeilen vor Uhrwarnung vor „synchron“ */
  private async setzeRuhezustand(letzter?: string): Promise<void> {
    const { wartend, abgelehnt } = await this.zaehleAusgang();
    if (abgelehnt.length > 0) {
      this.setzeZustand({
        art: 'fehler',
        grund: 'abgelehnt',
        text: `${abgelehnt.length === 1 ? '1 Änderung wurde' : `${abgelehnt.length} Änderungen wurden`} nicht angenommen: ${abgelehnt[0].abgelehnt}`,
        wartend,
      });
    } else if (this.uhrText) {
      this.setzeZustand({ art: 'fehler', grund: 'uhr', text: this.uhrText, wartend });
    } else if (letzter !== undefined) {
      this.setzeZustand({ art: 'synchron', letzter });
    } else if (this.zustandWert.art === 'fehler' && this.zustandWert.grund === 'abgelehnt') {
      // Die letzte Ablehnung ist weg (durch eine gültige Änderung ersetzt): bis zum nächsten Abgleich offen
      this.setzeZustand({ art: 'offline', wartend });
    }
  }

  private async beiFehler(fehler: unknown): Promise<void> {
    let wartend = 0;
    try {
      wartend = (await this.zaehleAusgang()).wartend;
    } catch {
      // Das Zählen ist nur Zusatzinfo für die Anzeige
    }
    const meldung = fehler instanceof Error ? fehler.message : String(fehler);
    const offline =
      (fehler instanceof TransportFehler && fehler.art === 'offline') ||
      (typeof navigator !== 'undefined' && navigator.onLine === false);
    if (offline) this.setzeZustand({ art: 'offline', wartend });
    else if (fehler instanceof TransportFehler && fehler.art === 'anmeldung')
      this.setzeZustand({ art: 'fehler', grund: 'anmeldung', text: meldung, wartend });
    else this.setzeZustand({ art: 'fehler', grund: 'server', text: meldung, wartend });
    this.planeWiederholung();
  }

  /** Nach einem Fehler: 2 s, 4 s, 8 s … höchstens 60 s */
  private planeWiederholung(): void {
    if (!this.gestartet) return;
    if (this.wiederholTimer) clearTimeout(this.wiederholTimer);
    const warte = Math.min(WARTEZEIT_START_MS * 2 ** this.fehlerAnzahl, WARTEZEIT_MAX_MS);
    this.fehlerAnzahl++;
    this.wiederholTimer = setTimeout(() => {
      this.wiederholTimer = null;
      this.starteLauf();
    }, warte);
  }

  // -------------------------------------------------------------------------
  // Hilfen
  // -------------------------------------------------------------------------

  private meldeDaten(anAndereTabs: boolean): void {
    for (const fn of this.datenHoerer) fn();
    if (anAndereTabs) this.kanal?.postMessage({ art: 'daten' });
  }

  /** Eine Sperre für Uhr und Ausgang: im Prozess hintereinander, über Tabs per Web Locks */
  private sperre<T>(fn: () => Promise<T>): Promise<T> {
    const lauf = this.kette.then(() => this.mitSperre(`urlaubsplaner-uhr-${this.gruppeId}`, fn));
    this.kette = lauf.catch(() => undefined);
    return lauf;
  }

  private mitSperre<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const sperren = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    return sperren ? sperren.request(name, fn) : fn();
  }
}
