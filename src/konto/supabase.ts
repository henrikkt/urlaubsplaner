// Supabase-Client für den Sync-Modus. Die Bibliothek wird nur bei Bedarf per dynamischem Import
// geladen, damit sie im Gast-Bundle nicht steckt (hier nur `import type`).

import type { SupabaseClient } from '@supabase/supabase-js';

const URL_WERT = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const KEY_WERT = (import.meta.env.VITE_SUPABASE_KEY ?? '').trim();

/** Wahr, wenn beide Variablen gesetzt sind (nur dann gibt es einen Login-Einstieg) */
export const SYNC_VERFUEGBAR: boolean = URL_WERT !== '' && KEY_WERT !== '';

let client: Promise<SupabaseClient> | null = null;

/** Liefert den einen gemeinsamen Client (Sitzung im Browser gespeichert, Token wird erneuert) */
export function holeSupabase(): Promise<SupabaseClient> {
  if (!SYNC_VERFUEGBAR) return Promise.reject(new Error('Sync ist nicht eingerichtet'));
  client ??= import('@supabase/supabase-js')
    .then(({ createClient }) =>
      createClient(URL_WERT, KEY_WERT, { auth: { persistSession: true, autoRefreshToken: true } }),
    )
    .catch((e: unknown) => {
      client = null; // beim nächsten Versuch neu laden (z. B. wenn gerade kein Netz war)
      throw e;
    });
  return client;
}
