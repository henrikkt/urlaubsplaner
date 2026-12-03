// Logik des Sync-Modus ohne React: hält den Stand der Pläne, setzt Änderungen sofort in der
// Oberfläche um (optimistisch), schreibt sie über den Sync-Motor in die lokale Datenbank und
// baut den Stand danach aus der Datenbank neu auf. Der Hook `useSyncPlan` legt sich nur dünn darum.
//
// Wichtig: Pläne aus dem Gast-Modus oder dem Startassistenten haben Feiertage ohne `id`.
// Sie laufen deshalb NIE durch `diffPlan`, sondern bekommen vorher neue IDs (`frischePlanIds`)
// und gehen über `zerlegePlan` (im Motor: `aendere(null, plan)`). Verglichen werden nur Pläne,
// die aus `setzePlaeneZusammen` stammen oder deren Feiertage bereits IDs haben.

import { duplizierePlan, neueId } from '../lib/plan';
import type { Plan } from '../lib/types';
import { eintragsSchluessel, setzePlaeneZusammen } from '../sync/eintraege';
import { uebernahmeAenderungen, vorschau, type Konfliktwahl, type UebernahmeVorschau } from '../sync/uebernahme';
import { LokaleSyncDb } from '../sync/lokaleDb';
import type { SyncMotor, SyncZustand } from '../sync/syncMotor';
import type { PlanInfo, SpeicherStatus } from './usePlan';

export interface SyncStand {
  bereit: boolean;
  plan: Plan | null;
  plaene: PlanInfo[];
  status: SpeicherStatus;
  hinweis: string | null;
  letztesBackup: string | null;
  sync: SyncZustand;
}

interface Abhaengigkeiten {
  db: LokaleSyncDb;
  motor: SyncMotor;
  userId: string;
  /** Meldet das Konto ab (kommt aus dem Konto-Hook) */
  abmelden?: () => Promise<void> | void;
}

const info = (p: Plan): PlanInfo => ({ id: p.id, name: p.name, planungsjahr: p.planungsjahr });

/** Feiertage ohne `id` bekommen eine; ohne solche Feiertage kommt derselbe Plan zurück */
function mitFeiertagsIds(plan: Plan): Plan {
  if (plan.feiertage.every((f) => f.id !== undefined)) return plan;
  return { ...plan, feiertage: plan.feiertage.map((f) => (f.id === undefined ? { ...f, id: neueId('f') } : f)) };
}

/** Kopie mit neuer Plan-ID und neuen Feiertags-IDs (für neue, importierte und duplizierte Pläne) */
function frischePlanIds(plan: Plan, name?: string): Plan {
  const kopie = duplizierePlan(plan, name);
  return { ...kopie, feiertage: kopie.feiertage.map((f) => ({ ...f, id: neueId('f') })) };
}

export class SyncPlanAktionen {
  private readonly db: LokaleSyncDb;
  private readonly motor: SyncMotor;
  private readonly userId: string;
  private readonly abmelden: (() => Promise<void> | void) | undefined;

  private plaene: Plan[] = [];
  private aktiverPlanId: string | null = null;
  private bereit = false;
  private assemblyHinweise: string[] = [];
  private geschlossenerHinweis: string | null = null;
  private letztesBackup: string | null = null;
  private fehlerText: string | null = null;
  private syncZustand: SyncZustand;

  private kette: Promise<unknown> = Promise.resolve();
  private offeneAufgaben = 0;
  private hoerer = new Set<() => void>();
  private abbestellen: (() => void)[] = [];
  private beendet = false;
  private cache: SyncStand | null = null;

  constructor(d: Abhaengigkeiten) {
    this.db = d.db;
    this.motor = d.motor;
    this.userId = d.userId;
    this.abmelden = d.abmelden;
    this.syncZustand = d.motor.zustand;
  }

  // -------------------------------------------------------------------------
  // Stand
  // -------------------------------------------------------------------------

  get stand(): SyncStand {
    this.cache ??= this.baueStand();
    return this.cache;
  }

  /** Meldet jede Änderung des Stands (für React) */
  beiAenderung(fn: () => void): () => void {
    this.hoerer.add(fn);
    return () => this.hoerer.delete(fn);
  }

  private baueStand(): SyncStand {
    const z = this.syncZustand;
    const status: SpeicherStatus = !this.bereit
      ? 'laden'
      : this.fehlerText !== null
        ? 'fehler'
        : z.art === 'laeuft'
        ? 'speichert'
        : z.art === 'offline'
          ? 'offline'
          : z.art === 'fehler'
            ? 'fehler'
            : 'gespeichert';
    const teile = [...this.assemblyHinweise, ...(z.art === 'fehler' ? [z.text] : []), ...(this.fehlerText ? [this.fehlerText] : [])];
    const text = teile.length > 0 ? teile.join(' ') : null;
    return {
      bereit: this.bereit,
      plan: this.aktiverPlan(),
      plaene: this.plaene.map(info),
      status,
      hinweis: text !== null && text !== this.geschlossenerHinweis ? text : null,
      letztesBackup: this.letztesBackup,
      sync: z,
    };
  }

  private melde(): void {
    this.cache = null;
    for (const fn of this.hoerer) fn();
  }

  private aktiverPlan(): Plan | null {
    return this.plaene.find((p) => p.id === this.aktiverPlanId) ?? null;
  }

  setzeSyncZustand(z: SyncZustand): void {
    this.syncZustand = z;
    this.melde();
  }

  // -------------------------------------------------------------------------
  // Lebenslauf
  // -------------------------------------------------------------------------

  /** Horcht auf den Motor (neue Daten, Zustand); die Rückgabe meldet wieder ab */
  beobachte(): () => void {
    const aus = [
      this.motor.beiDaten(() => void this.lade()),
      this.motor.beiZustand((z) => this.setzeSyncZustand(z)),
    ];
    this.abbestellen.push(...aus);
    return () => aus.forEach((f) => f());
  }

  /** Beendet alles: Beobachter weg, Motor aus, Datenbank zu */
  beende(): void {
    this.beendet = true;
    this.abbestellen.forEach((f) => f());
    this.abbestellen = [];
    this.hoerer.clear();
    this.motor.stop();
    this.db.schliesse();
  }

  /**
   * Beendet beim Verlassen: Beobachter und Motor sofort aus (keine Meldungen mehr an die Oberfläche,
   * kein zweiter Abgleich neben einer neuen Instanz), die Datenbank erst nach den ausstehenden
   * Schreibvorgängen schließen. Was im Ausgang liegt, sendet die nächste Sitzung.
   */
  async beendeNachSchreiben(): Promise<void> {
    this.abbestellen.forEach((f) => f());
    this.abbestellen = [];
    this.hoerer.clear();
    this.motor.stop();
    await this.fertig().catch(() => undefined);
    this.beende();
  }

  /** Wartet, bis alle bisher angestoßenen Schreibvorgänge samt Neuaufbau fertig sind */
  async fertig(): Promise<void> {
    let k: Promise<unknown>;
    do {
      k = this.kette;
      await k;
    } while (k !== this.kette);
  }

  /** Stand aus der Datenbank neu aufbauen (läuft hinter allen angestoßenen Schreibvorgängen) */
  lade(): Promise<void> {
    return this.einreihen(() => Promise.resolve());
  }

  /** Aufgaben laufen strikt nacheinander; am Ende steht jeweils der Neuaufbau aus der Datenbank */
  private einreihen(fn: () => Promise<void>): Promise<void> {
    this.offeneAufgaben++;
    const lauf = this.kette.then(async () => {
      try {
        await fn();
        await this.neuAufbau();
      } catch (fehler) {
        // Der Fehler bleibt sichtbar, bis der Nutzer den Hinweis schließt
        this.fehlerText = `Speichern ist fehlgeschlagen${fehler instanceof Error && fehler.message ? ` (${fehler.message})` : ''}.`;
        this.geschlossenerHinweis = null;
        this.bereit = true;
        this.melde();
        // Die Oberfläche zeigt wieder den echten Stand der Datenbank, keine nicht gespeicherte Änderung
        await this.neuAufbau().catch(() => undefined);
      } finally {
        this.offeneAufgaben--;
      }
    });
    this.kette = lauf;
    return lauf;
  }

  private async neuAufbau(): Promise<void> {
    if (this.beendet) return;
    const meta = await this.db.meta();
    const { plaene, hinweise } = setzePlaeneZusammen(await this.db.alleEintraege(), meta.ansicht);
    // Sind weitere Änderungen schon angestoßen, würde der Neuaufbau sie kurz zurücksetzen.
    // Dann übernimmt erst der Neuaufbau der letzten Aufgabe.
    if (this.offeneAufgaben > 1 && this.bereit) return;
    this.plaene = plaene;
    this.assemblyHinweise = hinweise;
    this.aktiverPlanId = plaene.some((p) => p.id === meta.aktiverPlanId) ? meta.aktiverPlanId : (plaene[0]?.id ?? null);
    this.letztesBackup = meta.letztesBackup ?? null;
    this.bereit = true;
    this.melde();
  }

  // -------------------------------------------------------------------------
  // Aktionen (für PlanZustand)
  // -------------------------------------------------------------------------

  aendere = (fn: (p: Plan) => Plan): void => {
    const alt = this.aktiverPlan();
    if (!alt) return;
    const geaendert = fn(alt);
    if (geaendert === alt) return;
    const neu = mitFeiertagsIds(geaendert);
    this.setzePlan(neu);
    // Die aktive Variante gehört nur in `meta.ansicht`, nie in den Ausgang
    const varianteGewechselt = neu.aktiveVariante !== alt.aktiveVariante;
    const fuerDiff = varianteGewechselt ? { ...neu, aktiveVariante: alt.aktiveVariante } : neu;
    void this.einreihen(async () => {
      if (varianteGewechselt) await this.merkeAnsicht({ [neu.id]: { aktiveVariante: neu.aktiveVariante } });
      await this.motor.aendere(alt, fuerDiff);
    });
  };

  wechslePlan = (id: string): void => {
    if (!this.plaene.some((p) => p.id === id)) return;
    this.aktiverPlanId = id;
    this.melde();
    void this.einreihen(() => this.db.setzeMeta({ aktiverPlanId: id }));
  };

  legePlanAn = (plan: Plan): void => {
    this.fuegeNeueHinzu([frischePlanIds(plan, plan.name)]);
  };

  duplizierePlan = (id: string): void => {
    const quelle = this.plaene.find((p) => p.id === id);
    if (quelle) this.fuegeNeueHinzu([frischePlanIds(quelle)]);
  };

  /** Importierte Pläne kommen immer mit neuen IDs dazu (`art` wird ignoriert, nichts wird ersetzt) */
  importiere = (neu: Plan[], _art?: 'hinzufuegen' | 'ersetzen'): void => {
    this.fuegeNeueHinzu(neu.map((p) => frischePlanIds(p, p.name)));
  };

  loeschePlan = (id: string): void => {
    if (!this.plaene.some((p) => p.id === id)) return;
    this.plaene = this.plaene.filter((p) => p.id !== id);
    if (this.aktiverPlanId === id) this.aktiverPlanId = this.plaene[0]?.id ?? null;
    const aktiv = this.aktiverPlanId;
    this.melde();
    void this.einreihen(async () => {
      await this.motor.loescheEintraegeVonPlan(id);
      await this.db.setzeMeta({ aktiverPlanId: aktiv });
    });
  };

  merkeBackup = (): void => {
    const jetzt = new Date().toISOString();
    this.letztesBackup = jetzt;
    this.melde();
    void this.einreihen(() => this.db.setzeMeta({ letztesBackup: jetzt }));
  };

  schliesseHinweis = (): void => {
    this.geschlossenerHinweis = this.stand.hinweis;
    this.fehlerText = null;
    this.melde();
  };

  allePlaene = (): Plan[] => [...this.plaene];

  /** Wurde der Dialog „Lokale Pläne übernehmen“ schon einmal angeboten? */
  uebernahmeAngeboten = async (): Promise<boolean> => (await this.db.meta()).uebernahmeAngeboten === true;

  /** Vorschau der Übernahme, mit den rohen Einträgen samt Löschmarken */
  uebernahmeVorschau = async (lokal: Plan[]): Promise<UebernahmeVorschau[]> =>
    vorschau(lokal, this.plaene, await this.db.alleEintraege());

  merkeUebernahmeAngeboten = (): Promise<void> => this.einreihen(() => this.db.setzeMeta({ uebernahmeAngeboten: true }));

  /**
   * Übernimmt lokale Gast-Pläne in den gemeinsamen Plan (Wahl pro Plan-ID, siehe `uebernahmeAenderungen`).
   * Die Gast-Daten werden nur gelesen, nie verändert. Danach gilt der Dialog als angeboten.
   */
  uebernimm = (lokal: Plan[], wahl: Record<string, Konfliktwahl>): Promise<void> =>
    this.einreihen(async () => {
      const aenderungen = uebernahmeAenderungen(lokal, this.plaene, wahl, () => neueId('f'), await this.db.alleEintraege());
      await this.motor.schreibeAenderungen(aenderungen);
      await this.db.setzeMeta({ uebernahmeAngeboten: true });
    });

  /** Gleicht sofort ab (für „Erst synchronisieren“ vor dem Abmelden) */
  synchronisiereJetzt = (): Promise<void> => this.motor.synchronisiereJetzt();

  /** Zeitpunkt des letzten erfolgreichen Abgleichs aus der lokalen Datenbank */
  letzterAbgleich = async (): Promise<string | null> => (await this.db.meta()).letzterAbgleich;

  /** Zählt den echten Ausgang (nach dem Schreiben aller angestoßenen Änderungen): wartend und abgelehnt */
  ausgangAnzahl = async (): Promise<{ wartend: number; abgelehnt: number }> => {
    await this.fertig().catch(() => undefined);
    const zeilen = await this.db.ausgang();
    const abgelehnt = zeilen.filter((z) => z.abgelehnt !== undefined).length;
    return { wartend: zeilen.length - abgelehnt, abgelehnt };
  };

  /** Vom Server abgelehnte Einträge im Ausgang, mit Grund (für die Detailansicht) */
  abgelehnte = async (): Promise<{ schluessel: string; grund: string }[]> =>
    (await this.db.ausgang()).flatMap((z) =>
      z.abgelehnt === undefined ? [] : [{ schluessel: eintragsSchluessel(z.schreibung), grund: z.abgelehnt }],
    );

  /** Verwirft abgelehnte Änderungen: Der Serverstand gilt dann wieder. Liefert die Zahl der verworfenen. */
  verwirfAbgelehnte = async (): Promise<number> => {
    await this.fertig().catch(() => undefined);
    const n = await this.motor.verwirfAbgelehnte();
    await this.lade();
    return n;
  };

  /** Löscht die lokale Datenbank dieses Kontos und meldet ab */
  loescheAlles = async (): Promise<void> => {
    await this.fertig();
    this.beende();
    await LokaleSyncDb.loesche(this.userId);
    this.plaene = [];
    this.aktiverPlanId = null;
    await this.abmelden?.();
  };

  // -------------------------------------------------------------------------
  // Hilfen
  // -------------------------------------------------------------------------

  private setzePlan(neu: Plan): void {
    this.plaene = this.plaene.map((p) => (p.id === neu.id ? neu : p));
    this.melde();
  }

  /** Neue Pläne (mit IDs) anlegen, der erste wird aktiv */
  private fuegeNeueHinzu(neue: Plan[]): void {
    if (neue.length === 0) return;
    this.plaene = [...this.plaene, ...neue];
    this.aktiverPlanId = neue[0].id;
    this.melde();
    void this.einreihen(async () => {
      await this.merkeAnsicht(Object.fromEntries(neue.map((p) => [p.id, { aktiveVariante: p.aktiveVariante }])));
      await this.db.setzeMeta({ aktiverPlanId: neue[0].id });
      for (const p of neue) await this.motor.aendere(null, p);
    });
  }

  private async merkeAnsicht(neu: Record<string, { aktiveVariante?: string }>): Promise<void> {
    const meta = await this.db.meta();
    await this.db.setzeMeta({ ansicht: { ...meta.ansicht, ...neu } });
  }
}
