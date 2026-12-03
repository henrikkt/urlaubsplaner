import { useEffect, useState } from 'react';
import type { PlanZustand } from '../hooks/usePlan';
import { Dialog } from './ui';
import { syncAnzeige, syncHilfe, syncKategorie, wartendeAenderungen } from './syncStatusText';

const TYP_NAMEN: Record<string, string> = {
  plan: 'Plan',
  person: 'Person',
  variante: 'Variante',
  block: 'Urlaubsblock',
  besonderer_tag: 'Besonderer Tag',
  ferien: 'Ferien',
  feiertag: 'Feiertag',
};

function lesbar(schluessel: string): string {
  return TYP_NAMEN[schluessel.split('|')[1] ?? ''] ?? 'Eintrag';
}

function zeitText(iso: string | null): string {
  if (iso === null) return 'noch nie';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '–' : d.toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
}

/** Sync-Anzeige in der Kopfzeile; Antippen öffnet die Details (nur im Sync-Modus) */
export function SyncStatus({ zustand }: { zustand: PlanZustand }) {
  const [offen, setOffen] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const [abgelehnt, setAbgelehnt] = useState<{ schluessel: string; grund: string }[]>([]);
  const [letzter, setLetzter] = useState<string | null>(null);
  const z = zustand.sync;
  const [verwirft, setVerwirft] = useState(false);
  const { abgelehnte, letzterAbgleich, verwirfAbgelehnte } = zustand;

  // Beim Öffnen und bei jedem neuen Zustand die abgelehnten Einträge neu lesen
  useEffect(() => {
    if (!offen || !abgelehnte) return;
    let weg = false;
    abgelehnte()
      .then((a) => !weg && setAbgelehnt(a))
      .catch(() => undefined);
    letzterAbgleich?.()
      .then((l) => !weg && setLetzter(l))
      .catch(() => undefined);
    return () => {
      weg = true;
    };
  }, [offen, abgelehnte, letzterAbgleich, z]);

  const schliesse = () => {
    setOffen(false);
    setAbgelehnt([]);
  };

  if (!z) return null;
  // Fehler beim Speichern auf diesem Gerät, obwohl der Abgleich selbst gesund ist
  const lokalerFehler = zustand.status === 'fehler' && z.art !== 'fehler';
  const anzeige = syncAnzeige(z, lokalerFehler);
  const hilfe = syncHilfe(z);

  const verwerfen = async () => {
    if (!verwirfAbgelehnte) return;
    setVerwirft(true);
    try {
      await verwirfAbgelehnte();
      setAbgelehnt([]);
    } finally {
      setVerwirft(false);
    }
  };

  const jetzt = async () => {
    if (!zustand.synchronisiereJetzt) return;
    setLaeuft(true);
    try {
      await zustand.synchronisiereJetzt();
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <>
      <span className="sr-only" role="status" aria-live="polite">
        {syncKategorie(z, lokalerFehler)}
      </span>
      <button type="button" className={`sync-status sync-${anzeige.ton}`} onClick={() => setOffen(true)} aria-haspopup="dialog">
        <span className="sync-status-text">{anzeige.text}</span>
      </button>
      <Dialog offen={offen} titel="Abgleich mit dem gemeinsamen Plan" onSchliessen={schliesse}>
        <p role="status" className="sync-detail-status">
          <strong>{anzeige.text}</strong>
        </p>
        <dl className="sync-details">
          <dt>Letzter Abgleich</dt>
          <dd>{zeitText(z.art === 'synchron' ? z.letzter : letzter)}</dd>
          <dt>Wartende Änderungen</dt>
          <dd>{wartendeAenderungen(z)}</dd>
        </dl>
        {lokalerFehler && (
          <p className="hinweis hinweis-warn" role="alert">
            {zustand.hinweis ?? 'Speichern ist fehlgeschlagen.'} Diese Änderung wurde auf diesem Gerät nicht gespeichert.
          </p>
        )}
        {hilfe && <p className="hinweis hinweis-warn">{hilfe}</p>}
        {abgelehnt.length > 0 && (
          <>
            <h3>Nicht angenommen</h3>
            <ul className="sync-abgelehnt">
              {abgelehnt.map((a) => (
                <li key={a.schluessel}>
                  <strong>{lesbar(a.schluessel)}</strong>: {a.grund}
                </li>
              ))}
            </ul>
            {verwirfAbgelehnte && (
              <>
                <p>Du kannst sie verwerfen. Dann gilt wieder der Stand aus dem gemeinsamen Plan.</p>
                <button type="button" className="btn" onClick={() => void verwerfen()} disabled={verwirft}>
                  {verwirft ? 'Wird verworfen …' : 'Abgelehnte verwerfen'}
                </button>
              </>
            )}
          </>
        )}
        <div className="dialog-fuss">
          <button type="button" className="btn" onClick={schliesse}>
            Schließen
          </button>
          <button type="button" className="btn btn-primaer" onClick={() => void jetzt()} disabled={laeuft || !zustand.synchronisiereJetzt}>
            {laeuft ? 'Wird synchronisiert …' : 'Jetzt synchronisieren'}
          </button>
        </div>
      </Dialog>
    </>
  );
}
