/**
 * Strikte Content-Security-Policy: nur eigene Dateien, keine externen Quellen, keine Inline-Skripte/-Styles.
 * Ist beim Build eine Supabase-Adresse gesetzt, darf die App zusätzlich genau dorthin (https und wss) verbinden.
 * Mehr braucht supabase-js nicht: Realtime läuft über WebSocket (connect-src), es gibt weder Bilder noch Worker von dort.
 */
export function erzeugeCsp(supabaseUrl?: string, supabaseKey?: string): string {
  const adresse = (supabaseUrl ?? '').trim();
  // Wie SYNC_VERFUEGBAR: nur mit Adresse UND Schlüssel gibt es Sync, sonst bleibt die CSP unverändert
  const mitSync = adresse !== '' && (supabaseKey ?? '').trim() !== '';
  let connect = "connect-src 'self'";
  if (mitSync) {
    let url: URL;
    try {
      url = new URL(adresse);
    } catch {
      throw new Error(`VITE_SUPABASE_URL ist keine gültige Adresse: "${adresse}". Erwartet wird zum Beispiel https://abc.supabase.co`);
    }
    if (url.protocol !== 'https:' || url.hostname === '' || !/^[a-z0-9.-]+$/i.test(url.hostname)) {
      throw new Error(`VITE_SUPABASE_URL muss eine https-Adresse sein, nicht "${adresse}". Erwartet wird zum Beispiel https://abc.supabase.co`);
    }
    connect += ` ${url.origin} ${url.origin.replace(/^https:/, 'wss:')}`;
  }
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "font-src 'self'",
    connect,
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');
}
