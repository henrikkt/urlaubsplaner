// Logik des Kontos ohne React: Anmelden, Sitzung wiederherstellen, Kennwort ändern, Abmelden.
// Der Supabase-Client und alles, was den Browser berührt (lokale Datenbank, Merkzettel, Netzstatus),
// kommen von außen hinein, damit die Regeln ohne Browser getestet werden können.
// `useKonto` legt sich nur dünn darum.

export type KontoZustand =
  | { art: 'aus' } // kein Supabase eingerichtet → kein Login
  | { art: 'gast' }
  | { art: 'laedt' }
  | {
      art: 'angemeldet';
      userId: string;
      email: string;
      gruppe: { id: string; name: string } | null;
      startKennwort: boolean;
    };

export interface KontoAktionen {
  /** `null` = angemeldet, sonst ein Fehlertext für die Oberfläche */
  anmelden(email: string, kennwort: string): Promise<string | null>;
  /**
   * `'wartend'`: Änderungen sind noch nicht gesendet, es wurde NICHT abgemeldet.
   * `'abgelehnt'`: nur vom Server abgelehnte Zeilen liegen im Ausgang, es wurde ebenfalls NICHT abgemeldet.
   */
  abmelden(o?: { trotzWartender?: boolean }): Promise<'ok' | 'wartend' | 'abgelehnt'>;
  /** `null` = geändert, sonst ein Fehlertext */
  aendereKennwort(neu: string): Promise<string | null>;
  /** Nur mit der Eingabe `LÖSCHEN`; `null` = gelöscht, sonst ein Fehlertext */
  loescheKonto(bestaetigung: string): Promise<string | null>;
}

export type KontoAnsicht = KontoZustand & KontoAktionen;

/** Ohne Supabase: keine Konto-Funktionen */
export const KONTO_AUS: KontoAnsicht = {
  art: 'aus',
  anmelden: async () => 'Die Anmeldung ist nicht eingerichtet.',
  abmelden: async () => 'ok',
  aendereKennwort: async () => 'Die Anmeldung ist nicht eingerichtet.',
  loescheKonto: async () => 'Die Anmeldung ist nicht eingerichtet.',
};

// ---------------------------------------------------------------------------
// Minimale Form des Supabase-Clients (echter `SupabaseClient` passt hinein)
// ---------------------------------------------------------------------------

export interface KontoNutzer {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
}

interface FehlerArt {
  message?: string;
  code?: string;
  status?: number;
  name?: string;
}

export interface KontoClient {
  auth: {
    signInWithPassword(c: { email: string; password: string }): Promise<{ data: { user: KontoNutzer | null }; error: FehlerArt | null }>;
    getSession(): Promise<{ data: { session: { user: KontoNutzer } | null }; error?: FehlerArt | null }>;
    onAuthStateChange(fn: (ereignis: string, sitzung: { user: KontoNutzer } | null) => void): {
      data: { subscription: { unsubscribe(): void } };
    };
    signOut(o?: { scope?: 'local' | 'global' | 'others' }): Promise<{ error: FehlerArt | null }>;
    updateUser(a: { password?: string; data?: Record<string, unknown> }): Promise<{ data: { user: KontoNutzer | null }; error: FehlerArt | null }>;
  };
  rpc(name: string): PromiseLike<{ data: unknown; error: FehlerArt | null }>;
}

export interface Merkzettel {
  get(schluessel: string): string | null;
  set(schluessel: string, wert: string): void;
  entferne(schluessel: string): void;
}

export interface KontoAbhaengigkeiten {
  holeClient: () => Promise<KontoClient>;
  /** Einträge im Ausgang dieses Kontos: noch zu sendende und vom Server abgelehnte */
  zaehleAusgang: (userId: string) => Promise<{ wartend: number; abgelehnt: number }>;
  /** Löscht die lokale Sync-Datenbank dieses Kontos */
  loescheDb: (userId: string) => Promise<void>;
  speicher: Merkzettel;
  istOnline: () => boolean;
}

// ---------------------------------------------------------------------------
// Texte und Fehler
// ---------------------------------------------------------------------------

export const MIN_KENNWORT = 12;
const TEXT_ZUGANG = 'E-Mail oder Kennwort stimmt nicht.';
const TEXT_NETZ = 'Für die Anmeldung brauchst du Internet.';
const TEXT_ALLGEMEIN = 'Die Anmeldung hat gerade nicht geklappt. Bitte versuch es gleich noch einmal.';

const NETZ_MUSTER = /failed to fetch|fetch failed|networkerror|network request failed|load failed|retryablefetch/i;

const alsFehler = (e: unknown): FehlerArt => (typeof e === 'object' && e !== null ? (e as FehlerArt) : {});

function istNetzFehler(e: unknown): boolean {
  const f = alsFehler(e);
  return e instanceof TypeError || f.status === 0 || NETZ_MUSTER.test(`${f.message ?? ''} ${f.name ?? ''}`);
}

/** Übersetzt einen Anmeldefehler in einen freundlichen Text (ohne E-Mail oder Einzelheiten) */
export function anmeldeFehlerText(fehler: unknown, online: boolean): string {
  const f = alsFehler(fehler);
  if (f.code === 'invalid_credentials' || /invalid login credentials/i.test(f.message ?? '')) return TEXT_ZUGANG;
  if (!online || istNetzFehler(fehler)) return TEXT_NETZ;
  return TEXT_ALLGEMEIN;
}

function kennwortFehlerText(fehler: unknown, online: boolean): string {
  const f = alsFehler(fehler);
  if (f.code === 'same_password') return 'Das neue Kennwort muss anders sein als das bisherige.';
  if (f.code === 'weak_password') return 'Dieses Kennwort ist zu leicht zu erraten. Nimm ein längeres oder ungewöhnlicheres.';
  if (!online || istNetzFehler(fehler)) return 'Zum Ändern des Kennworts brauchst du Internet.';
  return 'Das Kennwort konnte gerade nicht geändert werden. Bitte versuch es gleich noch einmal.';
}

/** Das Wort, das man zum Löschen des Kontos eintippen muss */
export const LOESCH_WORT = 'LÖSCHEN';
/** Bestätigung prüfen; NFC, damit ein zerlegtes Ö (manche Tastaturen) auch zählt */
export const istLoeschWort = (s: string): boolean => s.normalize('NFC') === LOESCH_WORT;

function loeschFehlerText(fehler: unknown, online: boolean): string {
  if (!online || istNetzFehler(fehler)) return 'Zum Löschen brauchst du Internet.';
  return 'Das Konto konnte gerade nicht gelöscht werden. Bitte versuch es gleich noch einmal.';
}

const gruppeSchluessel = (userId: string) => `urlaubsplaner-gruppe-${userId}`;
const LETZTER_NUTZER = 'urlaubsplaner-letzter-nutzer';

/** So lange darf der Start (Paket laden und Sitzung lesen) dauern, bevor die App mit dem Gemerkten weitermacht */
export const START_ZEITLIMIT_MS = 5000;

// ---------------------------------------------------------------------------
// Dienst
// ---------------------------------------------------------------------------

export class KontoDienst implements KontoAktionen {
  private z: KontoZustand = { art: 'laedt' };
  private hoerer = new Set<() => void>();
  private abmeldend = false;
  /** Wahr, solange der Stand nur aus dem Gemerkten stammt (kein Netz zum Prüfen) */
  private offline = false;
  private abbestellen: (() => void) | null = null;
  private start: Promise<void> | null = null;

  constructor(private readonly d: KontoAbhaengigkeiten) {}

  get zustand(): KontoZustand {
    return this.z;
  }

  beiAenderung(fn: () => void): () => void {
    this.hoerer.add(fn);
    return () => this.hoerer.delete(fn);
  }

  private setze(z: KontoZustand): void {
    this.z = z;
    for (const fn of this.hoerer) fn();
  }

  /**
   * Lädt den Client und stellt eine vorhandene Sitzung wieder her. Dauert das länger als das Zeitlimit,
   * geht es mit dem zuletzt gemerkten Nutzer und seiner Gruppe weiter (sonst als Gast); kommt die Sitzung
   * später doch noch, rückt der Rückruf des Clients den Stand gerade.
   */
  starte(): Promise<void> {
    this.start ??= (async () => {
      const echt = this.starteWirklich();
      let uhr: ReturnType<typeof setTimeout> | undefined;
      const zeit = new Promise<void>((ok) => {
        uhr = setTimeout(ok, START_ZEITLIMIT_MS);
      });
      await Promise.race([echt, zeit]);
      clearTimeout(uhr);
      if (this.z.art === 'laedt') this.setze(this.gemerkterStand() ?? { art: 'gast' });
    })();
    return this.start;
  }

  /*
   * Verhalten von supabase-js (auth-js, __loadSession), offline mit abgelaufenem Zugangstoken:
   * Die Sitzung bleibt im Browser gespeichert. getSession() versucht zu erneuern; scheitert das am Netz
   * (AuthRetryableFetchError), kommt `{ session: null, error }` zurück, die gespeicherte Sitzung bleibt
   * aber erhalten und wird später vom Hintergrund-Erneuern wieder aufgegriffen (Ereignis TOKEN_REFRESHED
   * bzw. SIGNED_IN). Ein Fehler ohne Sitzung heißt hier also NICHT „abgemeldet“. Nur `session: null`
   * ohne Fehler heißt: keine Sitzung (oder vom Server endgültig abgelehnt und entfernt).
   */
  private async starteWirklich(): Promise<void> {
    try {
      const client = await this.d.holeClient();
      this.abbestellen?.();
      const abo = client.auth.onAuthStateChange((ereignis, sitzung) => {
        if (this.abmeldend) return;
        if (ereignis === 'SIGNED_OUT') {
          // Zugang abgelaufen oder in einem anderen Tab abgemeldet. Die lokale Sync-Datenbank bleibt
          // bewusst stehen: Im Ausgang könnten noch nicht gesendete Änderungen liegen.
          this.vergissNutzer();
          this.setze({ art: 'gast' });
        } else if (sitzung) {
          const aktuell = this.z;
          if (aktuell.art !== 'angemeldet' || aktuell.userId !== sitzung.user.id || this.offline) {
            // Kein await auf Supabase im Rückruf (Sperre): erst nach dem Rückruf nachladen
            setTimeout(() => !this.abmeldend && void this.uebernimm(client, sitzung.user).catch(() => undefined), 0);
          } else if (ereignis === 'USER_UPDATED') {
            this.setze({ ...aktuell, email: sitzung.user.email ?? aktuell.email, startKennwort: startKennwort(sitzung.user) });
          }
        }
      });
      this.abbestellen = () => abo.data.subscription.unsubscribe();
      const { data, error } = await client.auth.getSession();
      const nutzer = data.session?.user ?? null;
      if (nutzer) await this.uebernimm(client, nutzer);
      else if (error && istNetzFehler(error)) this.faelltZurueck();
      else if (!(this.z.art === 'angemeldet' && !this.offline)) {
        this.vergissNutzer();
        this.setze({ art: 'gast' });
      }
    } catch {
      // Kein Netz und kein geladenes Paket (oder die Sitzung nicht lesbar)
      this.faelltZurueck();
    }
  }

  /** Mit dem zuletzt gemerkten Nutzer und seiner Gruppe weitermachen, sonst als Gast */
  private faelltZurueck(): void {
    if (this.z.art !== 'laedt') return;
    this.setze(this.gemerkterStand() ?? { art: 'gast' });
  }

  private gemerkterStand(): KontoZustand | null {
    const nutzer = leseLetztenNutzer(this.d.speicher.get(LETZTER_NUTZER));
    if (!nutzer) return null;
    const gruppe = leseGemerkteGruppe(this.d.speicher.get(gruppeSchluessel(nutzer.userId)));
    if (!gruppe) return null;
    this.offline = true;
    // Das Start-Kennwort lässt sich ohne Netz nicht prüfen: dann keine Aufforderung einblenden
    return { art: 'angemeldet', userId: nutzer.userId, email: nutzer.email, gruppe, startKennwort: false };
  }

  private vergissNutzer(): void {
    const nutzer = leseLetztenNutzer(this.d.speicher.get(LETZTER_NUTZER));
    if (nutzer) this.d.speicher.entferne(gruppeSchluessel(nutzer.userId));
    this.d.speicher.entferne(LETZTER_NUTZER);
    this.offline = false;
  }

  beende(): void {
    this.abbestellen?.();
    this.abbestellen = null;
    this.hoerer.clear();
  }

  private async uebernimm(client: KontoClient, nutzer: KontoNutzer): Promise<void> {
    const { gruppe, frisch } = await this.ladeGruppe(client, nutzer.id);
    this.offline = !frisch;
    this.d.speicher.set(LETZTER_NUTZER, JSON.stringify({ userId: nutzer.id, email: nutzer.email ?? '' }));
    this.setze({
      art: 'angemeldet',
      userId: nutzer.id,
      email: nutzer.email ?? '',
      gruppe,
      startKennwort: startKennwort(nutzer),
    });
  }

  /** Gruppe des Nutzers; ohne Netz die zuletzt gemerkte (damit man offline weiterarbeiten kann) */
  private async ladeGruppe(
    client: KontoClient,
    userId: string,
  ): Promise<{ gruppe: { id: string; name: string } | null; frisch: boolean }> {
    const schluessel = gruppeSchluessel(userId);
    try {
      const { data, error } = await client.rpc('meine_gruppe');
      if (error) throw error;
      const zeile = Array.isArray(data) ? (data[0] as { gruppe_id?: unknown; name?: unknown } | undefined) : undefined;
      if (zeile && typeof zeile.gruppe_id === 'string' && typeof zeile.name === 'string') {
        const gruppe = { id: zeile.gruppe_id, name: zeile.name };
        this.d.speicher.set(schluessel, JSON.stringify(gruppe));
        return { gruppe, frisch: true };
      }
      this.d.speicher.entferne(schluessel);
      return { gruppe: null, frisch: true };
    } catch {
      return { gruppe: leseGemerkteGruppe(this.d.speicher.get(schluessel)), frisch: false };
    }
  }

  async anmelden(email: string, kennwort: string): Promise<string | null> {
    const adresse = email.trim();
    if (adresse === '' || kennwort === '') return 'Bitte gib E-Mail und Kennwort ein.';
    try {
      const client = await this.d.holeClient();
      const { data, error } = await client.auth.signInWithPassword({ email: adresse, password: kennwort });
      if (error || !data.user) return anmeldeFehlerText(error ?? {}, this.d.istOnline());
      await this.uebernimm(client, data.user);
      return null;
    } catch (e) {
      return anmeldeFehlerText(e, this.d.istOnline());
    }
  }

  async abmelden(o: { trotzWartender?: boolean } = {}): Promise<'ok' | 'wartend' | 'abgelehnt'> {
    const vorher = this.z;
    if (vorher.art !== 'angemeldet') return 'ok';
    if (o.trotzWartender !== true) {
      // Nur Wartendes blockiert hart. Abgelehntes wird nie gesendet und bekommt einen eigenen, ruhigen Hinweis.
      const { wartend, abgelehnt } = await this.d.zaehleAusgang(vorher.userId);
      if (wartend > 0) return 'wartend';
      if (abgelehnt > 0) return 'abgelehnt';
    }

    // Erst die Oberfläche freigeben: Der Sync-Motor stoppt und schließt seine Datenbank, dann wird gelöscht.
    // Ein kurzer Abgabepunkt genügt: Eine noch offene Verbindung schließt sich beim Löschen ohnehin selbst
    // (onversionchange), das Löschen wartet dann nur kurz.
    this.abmeldend = true;
    this.setze({ art: 'laedt' });
    try {
      await new Promise((ok) => setTimeout(ok, 0));
      // Erst abmelden, dann löschen: Scheitert das Abmelden, gehen keine (wartenden) Daten verloren.
      const client = await this.d.holeClient();
      // Nur auf diesem Gerät abmelden, die Sitzungen auf anderen Geräten bleiben
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw new Error('Abmelden hat nicht geklappt');
      this.vergissNutzer();
      this.setze({ art: 'gast' });
      try {
        await this.d.loescheDb(vorher.userId);
      } catch {
        // Man ist schon abgemeldet. Bleibt die lokale Kopie liegen, ist das wie nach einem SIGNED_OUT (siehe oben).
      }
      return 'ok';
    } catch (e) {
      this.setze(vorher);
      throw e;
    } finally {
      this.abmeldend = false;
    }
  }

  async aendereKennwort(neu: string): Promise<string | null> {
    if (this.z.art !== 'angemeldet') return 'Dafür musst du angemeldet sein.';
    if (neu.length < MIN_KENNWORT) return `Das Kennwort braucht mindestens ${MIN_KENNWORT} Zeichen.`;
    try {
      const client = await this.d.holeClient();
      const { error } = await client.auth.updateUser({ password: neu, data: { kennwort_geaendert: true } });
      if (error) return kennwortFehlerText(error, this.d.istOnline());
      if (this.z.art === 'angemeldet') this.setze({ ...this.z, startKennwort: false });
      return null;
    } catch (e) {
      return kennwortFehlerText(e, this.d.istOnline());
    }
  }

  /**
   * Löscht das Konto auf dem Server und danach alles Lokale. Nur mit der Eingabe `LÖSCHEN`.
   * `null` = gelöscht (Zustand ist dann „gast“), sonst ein Fehlertext; bei einem Fehler bleibt lokal alles stehen.
   */
  async loescheKonto(bestaetigung: string): Promise<string | null> {
    const vorher = this.z;
    if (vorher.art !== 'angemeldet') return 'Dafür musst du angemeldet sein.';
    if (!istLoeschWort(bestaetigung)) return `Bitte tippe zur Sicherheit ${LOESCH_WORT} ein.`;

    // Während des Löschens keine Rückrufe des Clients (SIGNED_OUT) verarbeiten
    this.abmeldend = true;
    try {
      try {
        const client = await this.d.holeClient();
        const { error } = await client.rpc('konto_loeschen');
        if (error) return loeschFehlerText(error, this.d.istOnline());
      } catch (e) {
        return loeschFehlerText(e, this.d.istOnline());
      }

      // Ab hier ist das Konto auf dem Server weg: nie zurück zu „angemeldet“, alles Lokale so weit wie möglich räumen
      this.setze({ art: 'laedt' });
      await new Promise((ok) => setTimeout(ok, 0));
      try {
        await this.d.loescheDb(vorher.userId);
      } catch {
        // Die lokale Kopie lässt sich nicht löschen (z. B. blockiert): der Nutzer ist trotzdem weg
      }
      this.vergissNutzer();
      this.d.speicher.entferne(gruppeSchluessel(vorher.userId));
      try {
        const client = await this.d.holeClient();
        await client.auth.signOut({ scope: 'local' });
      } catch {
        // Die Sitzung gehört zu einem gelöschten Nutzer und ist ohnehin wertlos
      }
      this.setze({ art: 'gast' });
      return null;
    } finally {
      this.abmeldend = false;
    }
  }
}

function startKennwort(n: KontoNutzer): boolean {
  return n.user_metadata?.kennwort_geaendert !== true;
}

function leseGemerkteGruppe(roh: string | null): { id: string; name: string } | null {
  if (roh === null) return null;
  try {
    const w = JSON.parse(roh) as { id?: unknown; name?: unknown };
    return typeof w.id === 'string' && typeof w.name === 'string' ? { id: w.id, name: w.name } : null;
  } catch {
    return null;
  }
}

function leseLetztenNutzer(roh: string | null): { userId: string; email: string } | null {
  if (roh === null) return null;
  try {
    const w = JSON.parse(roh) as { userId?: unknown; email?: unknown };
    return typeof w.userId === 'string' ? { userId: w.userId, email: typeof w.email === 'string' ? w.email : '' } : null;
  } catch {
    return null;
  }
}
