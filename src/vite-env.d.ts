/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/react" />

interface ImportMetaEnv {
  /** "server" = Express-API (lokal), "browser" = IndexedDB (GitHub Pages) */
  readonly VITE_STORAGE_MODE: 'server' | 'browser';
  /** Adresse des Supabase-Projekts; nur im Sync-Modus gesetzt */
  readonly VITE_SUPABASE_URL?: string;
  /** Publishable Key von Supabase (kein Geheimnis); nur im Sync-Modus gesetzt */
  readonly VITE_SUPABASE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
