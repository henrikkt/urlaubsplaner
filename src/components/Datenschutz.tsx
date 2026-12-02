import { useEffect, useRef, useState } from 'react';
import type { PlanZustand } from '../hooks/usePlan';
import { formatDatum } from '../lib/datum';
import { FERIEN_QUELLE } from '../lib/schulferien';
import { SYNC_VERFUEGBAR } from '../konto/supabase';
import { exportiereBackup } from './ExportImport';
import { Dialog } from './ui';

const PERSIST_TEXT = {
  dauerhaft: '✓ Der Browser hat zugesagt, die Daten dauerhaft aufzubewahren.',
  'nicht-dauerhaft':
    'Der Browser hat noch nicht zugesagt, die Daten dauerhaft aufzubewahren. Bei Speichermangel könnte er sie löschen – deshalb ist ein Backup besonders wichtig. Als App installiert klappt die Zusage meist.',
  unbekannt: 'Dieser Browser sagt nicht, ob er die Daten dauerhaft aufbewahrt. Mach deshalb regelmäßig ein Backup.',
} as const;

export function Datenschutz({ zustand }: { zustand: PlanZustand }) {
  const [loeschDialog, setLoeschDialog] = useState(false);
  const [geloescht, setGeloescht] = useState(false);
  const browser = zustand.modus === 'browser';
  const sync = zustand.modus === 'sync';
  const [laeuft, setLaeuft] = useState(false);
  // Echter Ausgang aus der Datenbank (null = wird noch gelesen); zählt auch Wartendes im Verzug und Abgelehntes
  const [ausgang, setAusgang] = useState<{ wartend: number; abgelehnt: number } | null>(null);
  const [syncHinweis, setSyncHinweis] = useState<string | null>(null);
  const zaehle = zustand.ausgangAnzahl;
  const zaehleRef = useRef(zaehle);
  useEffect(() => {
    zaehleRef.current = zaehle;
  }, [zaehle]);
  const wartend = ausgang?.wartend ?? 0;
  const abgelehnt = ausgang?.abgelehnt ?? 0;
  const ausgangOffen = wartend + abgelehnt > 0;

  useEffect(() => {
    if (!loeschDialog || !sync) return;
    let aktuell = true;
    setAusgang(null);
    setSyncHinweis(null);
    void (zaehleRef.current?.() ?? Promise.resolve({ wartend: 0, abgelehnt: 0 })).then((a) => {
      if (aktuell) setAusgang(a);
    });
    return () => {
      aktuell = false;
    };
  }, [loeschDialog, sync]);

  return (
    <section aria-labelledby="titel-datenschutz" className="text-seite">
      <div className="seitenkopf">
        <div>
          <h1 id="titel-datenschutz">Datenschutz &amp; Daten</h1>
          <p className="unterzeile">Was mit deinen Daten passiert – in einfachen Worten.</p>
        </div>
      </div>

      {geloescht && (
        <div className="hinweis hinweis-ok" role="status">
          Alle Daten auf diesem Gerät wurden gelöscht.
        </div>
      )}

      <article className="karte">
        <h2>{SYNC_VERFUEGBAR ? 'Ohne Anmeldung (Gast)' : 'Deine Daten bleiben bei dir'}</h2>
        {browser || sync ? (
          <ul>
            <li>
              <strong>Alles bleibt auf diesem Gerät.</strong> Deine Planung wird nur hier im Browser gespeichert und nirgendwohin
              geschickt.
            </li>
            <li>
              <strong>Kein Konto, keine Anmeldung.</strong> Niemand außer dir kann deine Planung sehen.
            </li>
            <li>
              <strong>Kein Tracking, keine Werbung, keine Cookies.</strong> Es gibt keine Statistik-Dienste und keine eingebundenen
              fremden Inhalte.
            </li>
            <li>
              <strong>Kein Server.</strong> Feiertage und Schulferien sind in der App eingebaut. Nach dem ersten Laden funktioniert
              sie auch ohne Internet.
            </li>
          </ul>
        ) : (
          <ul>
            <li>
              <strong>Die Planung liegt auf dem PC</strong>, auf dem die App läuft (Datei <code>data/urlaubsplan.json</code>). Alle
              Geräte im WLAN sehen dieselben Daten.
            </li>
            <li>
              <strong>Kein Konto, kein Tracking, keine Werbung.</strong> Es werden keine Daten ins Internet geschickt.
            </li>
          </ul>
        )}
      </article>

      {SYNC_VERFUEGBAR && (
        <article className="karte">
          <h2>Mit Anmeldung (gemeinsam planen)</h2>
          <ul>
            <li>
              <strong>Gespeichert werden deine E-Mail-Adresse und deine Plandaten</strong> bei Supabase in Frankfurt (EU).
            </li>
            <li>
              <strong>Keine zusätzlichen Kopien auf anderen Servern.</strong> Sichern kannst du jederzeit selbst mit „Backup
              speichern“.
            </li>
            <li>
              <strong>Keine Mails, kein Tracking.</strong> Die App verschickt nichts und zählt nichts.
            </li>
            <li>
              <strong>Du kannst dein Konto jederzeit löschen:</strong> unter <a href="#/konto">Konto</a>.
            </li>
          </ul>
        </article>
      )}

      {browser && (
        <article className="karte">
          <h2>Wichtig: Backup machen</h2>
          <p>
            Wenn du im Browser die <strong>Browserdaten oder den Verlauf löschst</strong>, ist auch deine Urlaubsplanung weg. Das
            gilt auch, wenn du das Handy wechselst oder zurücksetzt. Speichere deshalb ab und zu ein Backup als Datei – die App
            erinnert dich nach 30 Tagen daran.
          </p>
          <p className="unterzeile">
            {zustand.letztesBackup ? `Letztes Backup: ${formatDatum(zustand.letztesBackup.slice(0, 10))}` : 'Noch kein Backup gemacht.'}
          </p>
          <div className="aktionen">
            <button type="button" className="btn btn-primaer" onClick={() => exportiereBackup(zustand)}>
              Backup jetzt speichern
            </button>
            <a className="btn" href="#/export">
              Backup einspielen …
            </a>
          </div>
          <h3 style={{ marginTop: 16 }}>Dauerhaft speichern (Browser)</h3>
          <p>Browser dürfen gespeicherte Daten bei Platzmangel aufräumen, es sei denn, sie haben zugesagt, sie zu behalten.</p>
          <p>{PERSIST_TEXT[zustand.persist]}</p>
          {zustand.persist === 'nicht-dauerhaft' && (
            <button type="button" className="btn btn-klein" onClick={() => void zustand.fordereDauerhaftAn()}>
              Dauerhaften Speicher erneut anfragen
            </button>
          )}
        </article>
      )}

      <article className="karte">
        <h2>Quellen</h2>
        <p>
          Feiertage werden in der App selbst berechnet. Die Schulferien stammen von der {FERIEN_QUELLE.quelle} (Stand{' '}
          {formatDatum(FERIEN_QUELLE.abgerufenAm)}), Lizenz {FERIEN_QUELLE.lizenz}. Angaben ohne Gewähr – bitte wichtige Termine
          beim Kultusministerium deines Landes prüfen.
        </p>
      </article>

      {(browser || sync) && (
        <article className="karte karte-gefahr">
          <h2>Alle Daten auf diesem Gerät löschen</h2>
          {sync ? (
            <p>Löscht nur die Daten auf diesem Gerät und meldet dich ab. Gemeinsame Pläne bleiben erhalten.</p>
          ) : (
            <p>Löscht alle Pläne und Einstellungen dieser App in diesem Browser. Andere Geräte sind nicht betroffen.</p>
          )}
          <button type="button" className="btn btn-gefahr" onClick={() => setLoeschDialog(true)}>
            Alle Daten auf diesem Gerät löschen
          </button>
        </article>
      )}

      <Dialog offen={loeschDialog} titel="Wirklich alles löschen?" onSchliessen={() => setLoeschDialog(false)}>
        {sync ? (
          <p>
            Dabei werden die Daten auf diesem Gerät gelöscht und du wirst abgemeldet. Die gemeinsamen Pläne bleiben erhalten, nach
            dem Anmelden sind sie wieder da.
          </p>
        ) : (
          <>
            <p>
              Dabei werden <strong>{zustand.plaene.length === 1 ? 'dein Plan' : `alle ${zustand.plaene.length} Pläne`}</strong>{' '}
              unwiderruflich von diesem Gerät gelöscht. Das kann nicht rückgängig gemacht werden.
            </p>
            <p>Tipp: Speichere vorher ein Backup, dann kannst du die Daten später wieder einspielen.</p>
          </>
        )}
        {sync && ausgang === null && <p role="status">Einen Moment, ich prüfe, ob noch etwas wartet …</p>}
        {sync && wartend > 0 && (
          <p className="hinweis hinweis-warn" role="alert">
            <strong>
              {wartend === 1 ? 'Es gibt noch eine Änderung, die nicht gesendet ist.' : `Es gibt noch ${wartend} Änderungen, die nicht gesendet sind.`}
            </strong>{' '}
            Sie gehen verloren, wenn du jetzt löschst. Am besten synchronisierst du erst.
          </p>
        )}
        {sync && abgelehnt > 0 && (
          <p className="hinweis hinweis-warn" role="alert">
            {abgelehnt === 1
              ? '1 Änderung wurde vom Server nicht angenommen und geht verloren.'
              : `${abgelehnt} Änderungen wurden vom Server nicht angenommen und gehen verloren.`}
          </p>
        )}
        {syncHinweis && (
          <p className="hinweis hinweis-warn" role="alert">
            {syncHinweis}
          </p>
        )}
        <div className="dialog-fuss">
          <button type="button" className="btn" onClick={() => exportiereBackup(zustand)}>
            Erst Backup speichern
          </button>
          {sync && wartend > 0 && (
            <button
              type="button"
              className="btn btn-primaer"
              disabled={laeuft}
              onClick={async () => {
                setLaeuft(true);
                setSyncHinweis(null);
                try {
                  await zustand.synchronisiereJetzt?.();
                } catch {
                  // Meldung kommt unten aus dem erneut gelesenen Ausgang
                }
                try {
                  const neu = (await zaehle?.()) ?? { wartend: 0, abgelehnt: 0 };
                  setAusgang(neu);
                  if (neu.wartend > 0) setSyncHinweis('Nicht alles konnte gesendet werden. Bist du online?');
                } finally {
                  setLaeuft(false);
                }
              }}
            >
              Erst synchronisieren
            </button>
          )}
          <button type="button" className="btn" onClick={() => setLoeschDialog(false)}>
            Abbrechen
          </button>
          <button
            type="button"
            className="btn btn-gefahr"
            disabled={laeuft || (sync && ausgang === null)}
            onClick={async () => {
              await zustand.loescheAlles();
              setLoeschDialog(false);
              setGeloescht(true);
            }}
          >
            {sync && ausgangOffen ? 'Trotzdem löschen (Änderungen gehen verloren)' : 'Ja, alles löschen'}
          </button>
        </div>
      </Dialog>
    </section>
  );
}
