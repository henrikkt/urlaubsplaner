import { describe, expect, it } from 'vitest';
// @ts-expect-error – reines JS-Modul ohne Typen
import { findeGeheimnisse } from './geheimnis-pruefung.mjs';

type Treffer = { pfad: string; zeile: number; muster: string };
const pruefe = (pfad: string, inhalt: string): Treffer[] =>
  findeGeheimnisse([{ pfad, inhalt }]) as Treffer[];

// Fälschungen werden zur Laufzeit zusammengesetzt, damit die Prüfung diese Datei nicht selbst findet.
const jwt = ['ey' + 'J' + 'a'.repeat(30), 'ey' + 'J' + 'b'.repeat(40), 'c'.repeat(30)].join('.');

describe('findeGeheimnisse', () => {
  it('findet ein JWT', () => {
    const t = pruefe('src/a.ts', `const x = "${jwt}";`);
    expect(t).toHaveLength(1);
    expect(t[0].muster).toBe('jwt');
    expect(t[0].zeile).toBe(1);
  });

  it('findet einen sb_secret_-Schlüssel', () => {
    const t = pruefe('src/a.ts', 'a\n' + 'sb_' + 'secret_' + 'x'.repeat(30));
    expect(t.map((x) => x.muster)).toEqual(['sb_secret']);
    expect(t[0].zeile).toBe(2);
  });

  it('findet service_role unter src/', () => {
    const t = pruefe('src/lib/x.ts', 'const k = "service' + '_role";');
    expect(t.map((x) => x.muster)).toEqual(['service_role']);
  });

  it('findet eine Datenbank-URL mit Zugangsdaten', () => {
    const t = pruefe('server/db.ts', 'postgres' + 'ql://user:pass' + '@host/db');
    expect(t.map((x) => x.muster)).toEqual(['datenbank-url']);
  });

  it('findet einen AGE-Schlüssel', () => {
    const t = pruefe('notizen.txt', 'AGE-SECRET' + '-KEY-1' + 'Q'.repeat(58));
    expect(t.map((x) => x.muster)).toEqual(['age-schluessel']);
  });

  it('findet einen privaten PEM-Schlüssel', () => {
    const t = pruefe('k.pem', '-----BEGIN ' + 'RSA PRIVATE KEY-----');
    expect(t.map((x) => x.muster)).toEqual(['privater-schluessel']);
  });

  it('ignoriert sb_publishable_, Kennwort und service_role außerhalb von src/', () => {
    expect(pruefe('src/a.ts', 'sb_' + 'publishable_' + 'x'.repeat(30))).toEqual([]);
    expect(pruefe('src/a.ts', 'Kennwort vergessen?')).toEqual([]);
    expect(pruefe('supabase/policies.sql', 'service' + '_role')).toEqual([]);
    expect(pruefe('docs/x.md', 'service' + '_role')).toEqual([]);
  });
});
