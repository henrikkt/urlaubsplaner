import { useEffect, useState } from 'react';
import type { PlanZustand } from '../hooks/usePlan';
import { Dialog } from './ui';
import { syncAnzeige, syncHilfe, wartendeAenderungen } from './syncStatusText';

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

function zeitText(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '–' : d.toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
}

/** Sync-Anzeige in der Kopfzeile; Antippen öffnet die Details (nur im Sync-Modus) */
export function SyncStatus({ zustand }: { zustand: PlanZustand }) {
  const [offen, setOffen] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const [abgelehnt, setAbgelehnt] = useState<{ schluessel: string; grund: string }[]>([]);
  const z = zustand.sync;
  const { abgelehnte } = zustand;

  // Beim Öffnen und bei jedem neuen Zustand die abgelehnten Einträge neu lesen
  useEffect(() => {
    if (!offen || !abgelehnte) return;
    let weg = false;
    void abgelehnte().then((a) => !weg && setAbgelehnt(a));
    return () => {
      weg = true;
    };
  }, [offen, abgelehnte, z]);

  if (!z) return null;
  const anzeige = syncAnzeige(z);
  const hilfe = syncHilfe(z);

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
      <button type="button" className={`sync-status sync-${anzeige.ton}`} onClick={() => setOffen(true)} aria-haspopup="dialog">
        <span className="sync-status-text">{anzeige.text}</span>
      </button>
      <Dialog offen={offen} titel="Abgleich mit dem gemeinsamen Plan" onSchliessen={() => setOffen(false)}>
        <p role="status" className="sync-detail-status">
          <strong>{anzeige.text}</strong>
        </p>
        <dl className="sync-details">
          <dt>Letzter Abgleich</dt>
          <dd>{z.art === 'synchron' ? zeitText(z.letzter) : 'noch nicht abgeschlossen'}</dd>
          <dt>Wartende Änderungen</dt>
          <dd>{wartendeAenderungen(z)}</dd>
        </dl>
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
          </>
        )}
        <div className="dialog-fuss">
          <button type="button" className="btn" onClick={() => setOffen(false)}>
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
