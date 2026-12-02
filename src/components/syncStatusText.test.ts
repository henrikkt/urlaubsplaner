import { describe, expect, it } from 'vitest';
import type { SyncZustand } from '../sync/syncMotor';
import { syncAnzeige, syncHilfe, syncKategorie, wartendeAenderungen } from './syncStatusText';

describe('syncAnzeige', () => {
  it('ordnet jeden Zustand dem festen Text zu', () => {
    const faelle: [SyncZustand, string][] = [
      [{ art: 'synchron', letzter: '2026-12-02T10:00:00Z' }, 'Synchron ✓'],
      [{ art: 'laeuft' }, 'Wird synchronisiert …'],
      [{ art: 'offline', wartend: 3 }, 'Offline – 3 Änderung(en) warten'],
      [{ art: 'fehler', grund: 'server', text: 'x', wartend: 1 }, 'Server nicht erreichbar'],
      [{ art: 'fehler', grund: 'anmeldung', text: 'x', wartend: 0 }, 'Nicht synchronisiert – Details'],
      [{ art: 'fehler', grund: 'abgelehnt', text: 'x', wartend: 0 }, 'Nicht synchronisiert – Details'],
      [{ art: 'fehler', grund: 'uhr', text: 'x', wartend: 0 }, 'Nicht synchronisiert – Details'],
    ];
    for (const [z, text] of faelle) expect(syncAnzeige(z).text).toBe(text);
  });

  it('zeigt einen lokalen Schreibfehler trotz gesundem Abgleich als nicht synchronisiert', () => {
    const a = syncAnzeige({ art: 'synchron', letzter: '2026-12-02T10:00:00Z' }, true);
    expect(a).toEqual({ text: 'Nicht synchronisiert – Details', ton: 'warn' });
    expect(syncAnzeige({ art: 'laeuft' }, true).text).toBe('Nicht synchronisiert – Details');
    expect(syncAnzeige({ art: 'offline', wartend: 1 }, true).text).toBe('Offline – 1 Änderung(en) warten');
    expect(syncAnzeige({ art: 'fehler', grund: 'server', text: '', wartend: 0 }, true).text).toBe('Server nicht erreichbar');
    expect(syncKategorie({ art: 'offline', wartend: 5 })).toBe('Offline');
  });

  it('zählt wartende Änderungen', () => {
    expect(wartendeAenderungen({ art: 'offline', wartend: 2 })).toBe(2);
    expect(wartendeAenderungen({ art: 'fehler', grund: 'uhr', text: '', wartend: 4 })).toBe(4);
    expect(wartendeAenderungen({ art: 'laeuft' })).toBe(0);
  });

  it('liefert Hilfetexte nur bei Fehlern', () => {
    expect(syncHilfe({ art: 'laeuft' })).toBeNull();
    expect(syncHilfe({ art: 'fehler', grund: 'server', text: '', wartend: 0 })).toBe(
      'Antwortet der Server länger nicht, ist das Projekt vielleicht pausiert. Deine Änderungen bleiben auf diesem Gerät gespeichert.',
    );
    expect(syncHilfe({ art: 'fehler', grund: 'uhr', text: '', wartend: 0 })).toContain('Uhrzeit');
    expect(syncHilfe({ art: 'fehler', grund: 'anmeldung', text: '', wartend: 0 })).toContain('Konto');
  });
});
