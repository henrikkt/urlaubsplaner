import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { PlanZustand } from '../hooks/usePlan';
import { istLoeschWort, LOESCH_WORT, MIN_KENNWORT, type KontoAnsicht } from '../konto/konto';
import { exportiereBackup } from './ExportImport';
import { Dialog } from './ui';

function Anmeldung({ konto }: { konto: KontoAnsicht }) {
  const [email, setEmail] = useState('');
  const [kennwort, setKennwort] = useState('');
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  const senden = async (e: FormEvent) => {
    e.preventDefault();
    setLaeuft(true);
    setFehler(null);
    const ergebnis = await konto.anmelden(email, kennwort);
    setLaeuft(false);
    if (ergebnis !== null) setFehler(ergebnis);
  };

  return (
    <>
      <article className="karte">
        <h2>Gemeinsam planen</h2>
        <p>
          Mit einem Konto planst ihr zusammen: Beide seht dieselben Pläne, Änderungen kommen auf jedem Gerät an – und was ihr
          ohne Netz einträgt, wird später nachgereicht. Ein Konto gibt es nur auf Einladung, die Person, die dich eingeladen hat,
          gibt dir die Zugangsdaten.
        </p>
        <p>Ohne Konto bleibt alles wie bisher: Deine Pläne liegen nur in diesem Browser.</p>
      </article>

      <article className="karte">
        <h2>Anmelden</h2>
        <form onSubmit={(e) => void senden(e)} className="konto-formular">
          <div className="feld">
            <label htmlFor="konto-email">E-Mail</label>
            <input
              id="konto-email"
              type="email"
              name="username"
              autoComplete="username"
              inputMode="email"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="feld">
            <label htmlFor="konto-kennwort">Kennwort</label>
            <input
              id="konto-kennwort"
              type="password"
              name="password"
              autoComplete="current-password"
              value={kennwort}
              onChange={(e) => setKennwort(e.target.value)}
              required
            />
          </div>
          {fehler && (
            <p className="hinweis hinweis-warn" role="alert">
              {fehler}
            </p>
          )}
          <button type="submit" className="btn btn-primaer" disabled={laeuft}>
            {laeuft ? 'Einen Moment …' : 'Anmelden'}
          </button>
        </form>
        <details className="konto-vergessen">
          <summary>Kennwort vergessen?</summary>
          <p>Frag die Person, die dich eingeladen hat. Sie kann es zurücksetzen.</p>
        </details>
      </article>
    </>
  );
}

function KennwortAendern({ konto }: { konto: KontoAnsicht }) {
  const [neu, setNeu] = useState('');
  const [meldung, setMeldung] = useState<{ ok: boolean; text: string } | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  const senden = async (e: FormEvent) => {
    e.preventDefault();
    setLaeuft(true);
    const fehler = await konto.aendereKennwort(neu);
    setLaeuft(false);
    if (fehler === null) {
      setNeu('');
      setMeldung({ ok: true, text: 'Dein Kennwort ist geändert.' });
    } else {
      setMeldung({ ok: false, text: fehler });
    }
  };

  return (
    <form onSubmit={(e) => void senden(e)} className="konto-formular">
      {/* Nur optisch verstecktes Feld (nicht `hidden`, das übergehen Kennwortmanager), damit Kennwortmanager wissen, zu welchem Konto das neue Kennwort gehört */}
      <input
        type="text"
        name="username"
        autoComplete="username"
        className="sr-only"
        value={konto.art === 'angemeldet' ? konto.email : ''}
        readOnly
        tabIndex={-1}
        aria-hidden="true"
      />
      <div className="feld">
        <label htmlFor="konto-neu">Neues Kennwort</label>
        <input
          id="konto-neu"
          type="password"
          name="new-password"
          autoComplete="new-password"
          minLength={MIN_KENNWORT}
          value={neu}
          onChange={(e) => setNeu(e.target.value)}
          aria-describedby="konto-neu-hinweis"
          required
        />
        <small id="konto-neu-hinweis">Mindestens {MIN_KENNWORT} Zeichen, gern ein ganzer Satz.</small>
      </div>
      {meldung && (
        <p className={`hinweis ${meldung.ok ? 'hinweis-info' : 'hinweis-warn'}`} role={meldung.ok ? 'status' : 'alert'}>
          {meldung.text}
        </p>
      )}
      <button type="submit" className="btn btn-primaer" disabled={laeuft}>
        {laeuft ? 'Einen Moment …' : 'Kennwort ändern'}
      </button>
    </form>
  );
}

function Abmelden({ konto, zustand }: { konto: KontoAnsicht; zustand: PlanZustand }) {
  const [blockiert, setBlockiert] = useState<'wartend' | 'abgelehnt' | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState<string | null>(null);

  const versuche = async (trotzWartender: boolean) => {
    setLaeuft(true);
    setMeldung(null);
    try {
      const ergebnis = await konto.abmelden({ trotzWartender });
      setBlockiert(ergebnis === 'ok' ? null : ergebnis);
    } catch {
      setMeldung('Das Abmelden hat nicht geklappt. Bitte versuch es noch einmal.');
    } finally {
      setLaeuft(false);
    }
  };

  const ersteSynchronisieren = async () => {
    setLaeuft(true);
    setMeldung(null);
    try {
      await zustand.synchronisiereJetzt?.();
      const ergebnis = await konto.abmelden();
      setBlockiert(ergebnis === 'ok' ? null : ergebnis);
      if (ergebnis === 'wartend') setMeldung('Es warten noch Änderungen. Bist du online?');
    } catch {
      setMeldung('Das Abmelden hat nicht geklappt. Bitte versuch es noch einmal.');
    } finally {
      setLaeuft(false);
    }
  };

  const verwerfenUndAbmelden = async () => {
    setLaeuft(true);
    setMeldung(null);
    try {
      await zustand.verwirfAbgelehnte?.();
      const ergebnis = await konto.abmelden();
      setBlockiert(ergebnis === 'ok' ? null : ergebnis);
    } catch {
      setMeldung('Das Abmelden hat nicht geklappt. Bitte versuch es noch einmal.');
    } finally {
      setLaeuft(false);
    }
  };

  if (blockiert === 'abgelehnt') {
    return (
      <div className="hinweis" role="status">
        <p>
          <strong>Einige Änderungen wurden vom gemeinsamen Plan nicht angenommen.</strong> Sie werden nie gesendet und
          bleiben nur auf diesem Gerät. Du kannst sie verwerfen, dann gilt der Stand aus dem gemeinsamen Plan.
        </p>
        {meldung && <p>{meldung}</p>}
        <div className="aktionen">
          <button type="button" className="btn btn-primaer" disabled={laeuft} onClick={() => void verwerfenUndAbmelden()}>
            Verwerfen und abmelden
          </button>
          <button type="button" className="btn" disabled={laeuft} onClick={() => void versuche(true)}>
            Abmelden, ohne zu verwerfen
          </button>
        </div>
      </div>
    );
  }

  if (blockiert === 'wartend') {
    return (
      <div className="hinweis hinweis-warn" role="alert">
        <p>
          <strong>Es gibt noch Änderungen, die nicht gesendet sind.</strong> Meldest du dich jetzt ab, gehen sie verloren.
        </p>
        {meldung && <p>{meldung}</p>}
        <div className="aktionen">
          <button type="button" className="btn btn-primaer" disabled={laeuft} onClick={() => void ersteSynchronisieren()}>
            Erst synchronisieren
          </button>
          <button type="button" className="btn btn-gefahr" disabled={laeuft} onClick={() => void versuche(true)}>
            Trotzdem abmelden (Änderungen gehen verloren)
          </button>
        </div>
      </div>
    );
  }
  return (
    <>
      {meldung && (
        <p className="hinweis hinweis-warn" role="alert">
          {meldung}
        </p>
      )}
      <button type="button" className="btn" disabled={laeuft} onClick={() => void versuche(false)}>
        Abmelden
      </button>
    </>
  );
}

function KontoLoeschen({ konto, zustand }: { konto: KontoAnsicht; zustand: PlanZustand }) {
  const [offen, setOffen] = useState(false);
  const [eingabe, setEingabe] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [gesichert, setGesichert] = useState(false);
  // Echter Ausgang aus der Datenbank (wie in Datenschutz), nicht der Anzeigestand des Abgleichs
  const [ausgang, setAusgang] = useState<{ wartend: number; abgelehnt: number } | null>(null);
  const zaehleRef = useRef(zustand.ausgangAnzahl);
  useEffect(() => {
    zaehleRef.current = zustand.ausgangAnzahl;
  }, [zustand.ausgangAnzahl]);
  useEffect(() => {
    if (!offen) return;
    let aktuell = true;
    setAusgang(null);
    void (zaehleRef.current?.() ?? Promise.resolve({ wartend: 0, abgelehnt: 0 })).then((a) => {
      if (aktuell) setAusgang(a);
    });
    return () => {
      aktuell = false;
    };
  }, [offen]);
  const wartend = (ausgang?.wartend ?? 0) + (ausgang?.abgelehnt ?? 0);

  const schliessen = () => {
    if (laeuft) return;
    setOffen(false);
    setEingabe('');
    setFehler(null);
  };

  const loeschen = async (e: FormEvent) => {
    e.preventDefault();
    if (!istLoeschWort(eingabe)) return;
    setLaeuft(true);
    setFehler(null);
    const ergebnis = await konto.loescheKonto(eingabe);
    // Bei Erfolg ist die Seite schon weg (Gast); sonst bleibt der Dialog mit dem Fehlertext stehen
    setLaeuft(false);
    if (ergebnis !== null) setFehler(ergebnis);
  };

  return (
    <>
      <button type="button" className="btn btn-gefahr" onClick={() => setOffen(true)}>
        Konto löschen
      </button>
      <Dialog offen={offen} titel="Konto löschen" onSchliessen={schliessen}>
        <form onSubmit={(e) => void loeschen(e)} className="konto-formular">
          <p>
            Deine gemeinsamen Pläne bleiben für die anderen Mitglieder erhalten. Bist du das letzte Mitglied, werden sie gelöscht.
          </p>
          <p>Dein Konto selbst wird endgültig gelöscht, das lässt sich nicht rückgängig machen.</p>
          {wartend > 0 && (
            <p className="hinweis hinweis-warn" role="alert">
              <strong>Es gibt noch Änderungen, die nicht gesendet sind.</strong> Sie gehen verloren, weil dein Konto gelöscht wird.
            </p>
          )}
          <div className="aktionen">
            <button
              type="button"
              className="btn"
              onClick={() => {
                exportiereBackup(zustand);
                setGesichert(true);
              }}
            >
              Vorher Backup speichern
            </button>
            {gesichert && <span role="status">Backup gespeichert.</span>}
          </div>
          <div className="feld">
            <label htmlFor="konto-loeschen-wort">Tippe zur Bestätigung {LOESCH_WORT} ein</label>
            <input
              id="konto-loeschen-wort"
              type="text"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={eingabe}
              onChange={(e) => setEingabe(e.target.value)}
            />
          </div>
          {fehler && (
            <p className="hinweis hinweis-warn" role="alert">
              {fehler}
            </p>
          )}
          <div className="dialog-fuss">
            <button type="button" className="btn" disabled={laeuft} onClick={schliessen}>
              Abbrechen
            </button>
            <button type="submit" className="btn btn-gefahr" disabled={laeuft || !istLoeschWort(eingabe)}>
              {laeuft ? 'Einen Moment …' : 'Konto endgültig löschen'}
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

export function Konto({ konto, zustand, onUebernehmen }: { konto: KontoAnsicht; zustand: PlanZustand; onUebernehmen?: () => void }) {
  return (
    <section aria-labelledby="titel-konto" className="text-seite konto-seite">
      <div className="seitenkopf">
        <div>
          <h1 id="titel-konto">Konto</h1>
          <p className="unterzeile">Anmelden, Kennwort und gemeinsamer Plan.</p>
        </div>
      </div>

      {konto.art === 'laedt' && (
        <p role="status" className="karte">
          Einen Moment, die Sonne geht gleich auf …
        </p>
      )}

      {konto.art === 'gast' && <Anmeldung konto={konto} />}

      {konto.art === 'angemeldet' && (
        <>
          {konto.startKennwort && (
            <p className="hinweis hinweis-info" role="status">
              <strong>Bitte wähle jetzt dein eigenes Kennwort.</strong> Das Start-Kennwort kennt noch die Person, die dich eingeladen hat.
            </p>
          )}
          <article className="karte">
            <h2>Dein Konto</h2>
            <dl className="konto-daten">
              <dt>E-Mail</dt>
              <dd>{konto.email}</dd>
              <dt>Gemeinsamer Plan</dt>
              <dd>{konto.gruppe ? konto.gruppe.name : 'Dein Konto ist noch keinem gemeinsamen Plan zugeordnet.'}</dd>
            </dl>
          </article>
          {zustand.modus === 'sync' && onUebernehmen && (
            <article className="karte">
              <h2>Lokale Pläne</h2>
              <p>
                Übernimm Pläne, die bisher nur auf diesem Gerät lagen, in den gemeinsamen Plan. Du siehst vorher, was passiert. Deine
                Pläne auf diesem Gerät bleiben zusätzlich erhalten.
              </p>
              <button type="button" className="btn" onClick={onUebernehmen}>
                Lokale Pläne übernehmen
              </button>
            </article>
          )}
          <article className="karte">
            <h2>Kennwort ändern</h2>
            <KennwortAendern konto={konto} />
          </article>
          <article className="karte">
            <h2>Abmelden</h2>
            <p>Beim Abmelden wird die Kopie der gemeinsamen Pläne auf diesem Gerät gelöscht. Deine Pläne als Gast bleiben.</p>
            <Abmelden konto={konto} zustand={zustand} />
          </article>
          <article className="karte">
            <h2>Konto löschen</h2>
            <p>Dein Konto wird endgültig gelöscht. Deine Pläne als Gast bleiben auf diesem Gerät.</p>
            <KontoLoeschen konto={konto} zustand={zustand} />
          </article>
        </>
      )}
    </section>
  );
}
