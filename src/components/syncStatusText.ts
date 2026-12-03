// Texte und Zuordnung für die Sync-Anzeige in der Kopfzeile (ohne React, damit leicht zu testen)

import type { SyncZustand } from '../sync/syncMotor';

export type SyncTon = 'ok' | 'laeuft' | 'offline' | 'warn' | 'fehler';

export interface SyncAnzeige {
  text: string;
  ton: SyncTon;
}

/** Fester Text je Zustand; `fehler` mit Grund `server` ist „Server nicht erreichbar“, alle anderen Gründe führen in die Details */
export function syncAnzeige(z: SyncZustand, lokalerFehler = false): SyncAnzeige {
  // Ein Schreibfehler auf diesem Gerät zählt mehr als ein gesunder Abgleich
  if (lokalerFehler && (z.art === 'synchron' || z.art === 'laeuft')) {
    return { text: 'Nicht synchronisiert – Details', ton: 'warn' };
  }
  switch (z.art) {
    case 'synchron':
      return { text: 'Synchron ✓', ton: 'ok' };
    case 'laeuft':
      return { text: 'Wird synchronisiert …', ton: 'laeuft' };
    case 'offline':
      return { text: z.wartend === 1 ? 'Offline – 1 Änderung wartet' : `Offline – ${z.wartend} Änderungen warten`, ton: 'offline' };
    case 'fehler':
      return z.grund === 'server'
        ? { text: 'Server nicht erreichbar', ton: 'fehler' }
        : { text: 'Nicht synchronisiert – Details', ton: 'warn' };
  }
}

/** Zahl der Änderungen, die noch auf diesem Gerät warten */
export function wartendeAenderungen(z: SyncZustand): number {
  return z.art === 'offline' || z.art === 'fehler' ? z.wartend : 0;
}

/** Hilfetext passend zum Fehlergrund (null, wenn es keinen gibt) */
export function syncHilfe(z: SyncZustand): string | null {
  if (z.art !== 'fehler') return null;
  switch (z.grund) {
    case 'server':
      return 'Antwortet der Server länger nicht, ist das Projekt vielleicht pausiert. Deine Änderungen bleiben auf diesem Gerät gespeichert.';
    case 'uhr':
      return 'Bitte prüfe Datum und Uhrzeit deines Geräts. Geht die Uhr falsch, nimmt der Server Änderungen nicht an.';
    case 'anmeldung':
      return 'Deine Anmeldung ist abgelaufen. Melde dich unter „Konto“ noch einmal an, dann geht es weiter.';
    case 'abgelehnt':
      return 'Der Server hat einzelne Änderungen nicht angenommen. Deine Änderungen bleiben auf diesem Gerät gespeichert.';
  }
}

/** Kurze Kategorie für Screenreader (ohne wechselnde Zahlen) */
export function syncKategorie(z: SyncZustand, lokalerFehler = false): string {
  if (lokalerFehler && (z.art === 'synchron' || z.art === 'laeuft')) return 'Nicht synchronisiert';
  switch (z.art) {
    case 'synchron':
      return 'Synchron';
    case 'laeuft':
      return 'Wird synchronisiert';
    case 'offline':
      return 'Offline';
    case 'fehler':
      return z.grund === 'server' ? 'Server nicht erreichbar' : 'Nicht synchronisiert';
  }
}
