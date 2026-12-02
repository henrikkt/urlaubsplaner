import { useEffect, useState } from 'react';
import type { PlanZustand } from '../hooks/usePlan';
import type { Plan } from '../lib/types';
import { BrowserSpeicher } from '../speicher/browser';
import type { Konfliktwahl, UebernahmeVorschau } from '../sync/uebernahme';
import { Dialog } from './ui';

/**
 * Liest die Gast-Pläne dieses Geräts (der Gast-Speicher bleibt unverändert; `load` legt bei beschädigten Plänen
 * wie im Gast-Modus eine Defekt-Kopie ab). `null` = Lesen fehlgeschlagen, dann wird nichts angeboten und nichts gemerkt.
 */
export async function ladeLokalePlaene(): Promise<Plan[] | null> {
  try {
    return (await new BrowserSpeicher().load())?.ab.plaene ?? [];
  } catch {
    return null;
  }
}

const OPTIONEN: { wert: Konfliktwahl; text: string }[] = [
  { wert: 'zusammenfuehren', text: 'Zusammenführen' },
  { wert: 'eigener', text: 'Als eigenen Plan' },
  { wert: 'ueberspringen', text: 'Überspringen' },
];

function Inhalt({ lokal, zustand, onFertig }: { lokal: Plan[]; zustand: PlanZustand; onFertig: () => void }) {
  const [zeilen, setZeilen] = useState<UebernahmeVorschau[] | null>(null);
  useEffect(() => {
    let weg = false;
    void (zustand.uebernahmeVorschau?.(lokal) ?? Promise.resolve([])).then((z) => !weg && setZeilen(z)).catch(() => !weg && setZeilen([]));
    return () => {
      weg = true;
    };
    // nur beim Öffnen: die Vorschau gilt für den Stand in diesem Moment
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lokal]);
  const [aus, setAus] = useState<Set<string>>(new Set());
  const [konflikt, setKonflikt] = useState<Record<string, Konfliktwahl>>({});
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  const schalte = (id: string) =>
    setAus((a) => {
      const neu = new Set(a);
      if (!neu.delete(id)) neu.add(id);
      return neu;
    });

  const uebernehmen = async () => {
    setLaeuft(true);
    setFehler(null);
    const wahl: Record<string, Konfliktwahl> = {};
    for (const z of zeilen ?? []) {
      if (aus.has(z.planId)) wahl[z.planId] = 'ueberspringen';
      else if (z.art === 'gleicher-name' || (z.art === 'gleiche-id' && z.weichtAb)) wahl[z.planId] = konflikt[z.planId] ?? 'zusammenfuehren';
    }
    try {
      await zustand.uebernimm?.(lokal, wahl);
      onFertig();
    } catch {
      setFehler('Das Übernehmen hat nicht geklappt. Bitte versuch es noch einmal.');
    } finally {
      setLaeuft(false);
    }
  };

  if (zeilen === null) return <p role="status">Einen Moment …</p>;
  if (zeilen.length === 0) {
    return (
      <>
        <p>Auf diesem Gerät liegen keine lokalen Pläne.</p>
        <div className="dialog-fuss">
          <button type="button" className="btn btn-primaer uebernahme-knopf" onClick={onFertig}>
            Schließen
          </button>
        </div>
      </>
    );
  }

  const gewaehlt = zeilen.filter((z) => !aus.has(z.planId)).length;
  return (
    <>
      <p>Möchtest du Pläne, die bisher nur auf diesem Gerät lagen, in den gemeinsamen Plan übernehmen?</p>
      <p>Deine Pläne auf diesem Gerät bleiben zusätzlich erhalten.</p>
      <ul className="uebernahme-liste">
        {zeilen.map((z) => (
          <li key={z.planId} className="uebernahme-zeile">
            <label className="uebernahme-wahl">
              <input type="checkbox" checked={!aus.has(z.planId)} onChange={() => schalte(z.planId)} />
              <span>
                <strong>{z.name}</strong> ({z.jahr})
                <small className="hilfe">
                  {z.art === 'neu' && 'Wird neu angelegt.'}
                  {z.art === 'gleiche-id' &&
                    (z.anzahlNeu ? `Gibt es schon im gemeinsamen Plan, ${z.anzahlNeu} fehlende Einträge kämen dazu.` : 'Gibt es schon im gemeinsamen Plan, es gibt nichts Neues.')}
                  {z.art === 'gleiche-id' && z.weichtAb && (
                    <>
                      {' '}
                      Weicht ab: Änderungen auf diesem Gerät an bestehenden Einträgen werden nicht übernommen.
                    </>
                  )}
                  {z.art === 'gleicher-name' && 'Einen Plan mit diesem Namen und Jahr gibt es schon.'}
                </small>
              </span>
            </label>
            {(z.art === 'gleicher-name' || (z.art === 'gleiche-id' && z.weichtAb)) && !aus.has(z.planId) && (
              <div className="feld">
                <label htmlFor={`uebernahme-${z.planId}`}>Was soll passieren mit „{z.name}“?</label>
                <select
                  id={`uebernahme-${z.planId}`}
                  value={konflikt[z.planId] ?? 'zusammenfuehren'}
                  onChange={(e) => setKonflikt((k) => ({ ...k, [z.planId]: e.target.value as Konfliktwahl }))}
                >
                  {OPTIONEN.map((o) => (
                    <option key={o.wert} value={o.wert}>
                      {z.art === 'gleiche-id' && o.wert === 'zusammenfuehren' ? 'Nur Fehlendes ergänzen' : o.text}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="hilfe">
        „Als eigenen Plan“ legt bei jedem Übernehmen eine neue Kopie an. Alles andere ergänzt nur, was fehlt, und lässt sich ohne Doppelte
        wiederholen.
      </p>
      {fehler && (
        <p className="hinweis hinweis-warn" role="alert">
          {fehler}
        </p>
      )}
      <div className="dialog-fuss">
        <button type="button" className="btn uebernahme-knopf" disabled={laeuft} onClick={onFertig}>
          Nicht jetzt
        </button>
        <button type="button" className="btn btn-primaer uebernahme-knopf" disabled={laeuft || gewaehlt === 0} onClick={() => void uebernehmen()}>
          {laeuft ? 'Einen Moment …' : 'Übernehmen'}
        </button>
      </div>
    </>
  );
}

/** Dialog „Lokale Pläne übernehmen“; `lokal` = null heißt geschlossen */
export function Uebernahme({ lokal, zustand, onSchliessen }: { lokal: Plan[] | null; zustand: PlanZustand; onSchliessen: () => void }) {
  const schliesse = () => {
    void zustand.merkeUebernahmeAngeboten?.();
    onSchliessen();
  };
  return (
    <Dialog offen={lokal !== null} titel="Lokale Pläne übernehmen" onSchliessen={schliesse} breit>
      {lokal && <Inhalt lokal={lokal} zustand={zustand} onFertig={schliesse} />}
    </Dialog>
  );
}
