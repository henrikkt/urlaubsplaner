import { describe, expect, it } from 'vitest';
import { erzeugeCsp } from './csp';

const BISHERIGE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

describe('erzeugeCsp', () => {
  it('ohne Adresse ist die CSP genau die bisherige', () => {
    expect(erzeugeCsp()).toBe(BISHERIGE_CSP);
    expect(erzeugeCsp('')).toBe(BISHERIGE_CSP);
    expect(erzeugeCsp('   ')).toBe(BISHERIGE_CSP);
  });

  it('mit Adresse erlaubt connect-src genau die Adresse und die wss-Adresse', () => {
    const csp = erzeugeCsp('https://abc.supabase.co');
    expect(csp).toContain("connect-src 'self' https://abc.supabase.co wss://abc.supabase.co;");
    expect(csp).toBe(BISHERIGE_CSP.replace("connect-src 'self'", "connect-src 'self' https://abc.supabase.co wss://abc.supabase.co"));
  });

  it('ein Schrägstrich am Ende oder Leerraum stört nicht', () => {
    expect(erzeugeCsp(' https://abc.supabase.co/ ')).toBe(erzeugeCsp('https://abc.supabase.co'));
  });

  it('lehnt Adressen ab, die keine gültigen https-Adressen sind', () => {
    for (const falsch of ['http://abc.supabase.co', 'abc.supabase.co', 'ftp://abc.supabase.co', 'https://', 'https://*.supabase.co; script-src *']) {
      expect(() => erzeugeCsp(falsch), falsch).toThrow(/VITE_SUPABASE_URL/);
    }
  });
});
