// Dünner React-Mantel um `SyncPlanAktionen`: öffnet die lokale Datenbank, startet den Motor und
// gibt den Stand als `PlanZustand` weiter. Beim Verlassen wird der Motor gestoppt und die DB geschlossen.

import { useEffect, useMemo, useState } from 'react';
import { LokaleSyncDb } from '../sync/lokaleDb';
import { SyncMotor } from '../sync/syncMotor';
import type { SyncTransport } from '../sync/transport';
import { fordereDauerhaftAn, persistStatus, type PersistStatus } from '../speicher/browser';
import { SyncPlanAktionen, type SyncStand } from './syncPlanAktionen';
import type { PlanZustand } from './usePlan';

export interface SyncOptionen {
  userId: string;
  gruppeId: string;
  transport: SyncTransport;
  /** Meldet das Konto ab (für „Alle Daten löschen“) */
  abmelden?: () => Promise<void> | void;
}

const FEHLER_OEFFNEN = 'Der lokale Speicher lässt sich nicht öffnen (zum Beispiel im privaten Modus oder bei vollem Speicher). Bitte lade die Seite neu.';

const LEER: SyncStand = {
  bereit: false,
  plan: null,
  plaene: [],
  status: 'laden',
  hinweis: null,
  letztesBackup: null,
  sync: { art: 'laeuft' },
};

export function useSyncPlan(o: SyncOptionen): PlanZustand {
  const { userId, gruppeId, transport, abmelden } = o;
  const [aktionen, setAktionen] = useState<SyncPlanAktionen | null>(null);
  const [stand, setStand] = useState<SyncStand>(LEER);
  const [persist, setPersist] = useState<PersistStatus>('unbekannt');

  // `transport` muss referenziell stabil sein (z. B. per useMemo), sonst wird bei jedem Render neu geöffnet
  useEffect(() => {
    let abgebrochen = false;
    let aktuell: SyncPlanAktionen | null = null;
    void (async () => {
      let db: LokaleSyncDb;
      try {
        db = await LokaleSyncDb.oeffne(userId);
      } catch {
        // z. B. privater Modus oder voller Speicher: Fehlerzustand statt ewig „Lädt …“
        if (!abgebrochen) setStand({ ...LEER, status: 'fehler', hinweis: FEHLER_OEFFNEN, sync: { art: 'fehler', grund: 'server', wartend: 0, text: FEHLER_OEFFNEN } });
        return;
      }
      if (abgebrochen) {
        db.schliesse();
        return;
      }
      const motor = new SyncMotor({ db, transport, gruppeId });
      aktuell = new SyncPlanAktionen({ db, motor, userId, abmelden });
      aktuell.beiAenderung(() => !abgebrochen && aktuell && setStand(aktuell.stand));
      aktuell.beobachte();
      await aktuell.lade();
      if (abgebrochen) return;
      setAktionen(aktuell);
      setStand(aktuell.stand);
      motor.start();
      setPersist(await persistStatus());
    })();
    return () => {
      abgebrochen = true;
      // Motor und Beobachter sofort aus, DB erst nach ausstehenden Schreibvorgängen schließen
      if (aktuell) void aktuell.beendeNachSchreiben();
      setAktionen(null);
      setStand(LEER);
    };
    // `abmelden` wird bewusst nicht beobachtet: ein neuer Callback soll die Datenbank nicht neu öffnen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, gruppeId, transport]);

  return useMemo<PlanZustand>(
    () => ({
      bereit: stand.bereit,
      plan: stand.plan,
      plaene: stand.plaene,
      mehrerePlaene: true,
      modus: 'sync',
      aendere: (fn) => aktionen?.aendere(fn),
      status: stand.status,
      hinweis: stand.hinweis,
      schliesseHinweis: () => aktionen?.schliesseHinweis(),
      letztesBackup: stand.letztesBackup,
      merkeBackup: () => aktionen?.merkeBackup(),
      persist,
      fordereDauerhaftAn: async () => setPersist(await fordereDauerhaftAn()),
      wechslePlan: (id) => aktionen?.wechslePlan(id),
      legePlanAn: (p) => aktionen?.legePlanAn(p),
      duplizierePlan: (id) => aktionen?.duplizierePlan(id),
      loeschePlan: (id) => aktionen?.loeschePlan(id),
      importiere: (plaene, art) => aktionen?.importiere(plaene, art),
      allePlaene: () => aktionen?.allePlaene() ?? [],
      loescheAlles: async () => {
        await aktionen?.loescheAlles();
      },
      uebernahmeAngeboten: async () => (await aktionen?.uebernahmeAngeboten()) ?? true,
      merkeUebernahmeAngeboten: async () => {
        await aktionen?.merkeUebernahmeAngeboten();
      },
      uebernahmeVorschau: async (lokal) => (await aktionen?.uebernahmeVorschau(lokal)) ?? [],
      uebernimm: async (lokal, wahl) => {
        await aktionen?.uebernimm(lokal, wahl);
      },
      sync: stand.sync,
      letzterAbgleich: async () => (await aktionen?.letzterAbgleich()) ?? null,
      ausgangAnzahl: async () => (await aktionen?.ausgangAnzahl()) ?? { wartend: 0, abgelehnt: 0 },
      abgelehnte: async () => (await aktionen?.abgelehnte()) ?? [],
      verwirfAbgelehnte: async () => (await aktionen?.verwirfAbgelehnte()) ?? 0,
      synchronisiereJetzt: async () => {
        await aktionen?.synchronisiereJetzt();
      },
    }),
    [aktionen, stand, persist],
  );
}
