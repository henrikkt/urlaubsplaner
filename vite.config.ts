import { loadEnv, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { erzeugeCsp } from './scripts/csp.ts';

const PORT = Number(process.env.PORT ?? 3027);

/** Lädt die selbst gehostete Schrift früh vor (Dateiname mit Hash steht erst nach dem Bundling fest). */
function schriftVorladen(): Plugin {
  let basis = '/';
  return {
    name: 'urlaubsplaner-schrift-vorladen',
    apply: 'build',
    configResolved(c) {
      basis = c.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler: (_html, ctx) => {
        const datei = Object.keys(ctx.bundle ?? {}).find((n) => /nunito.*.woff2$/.test(n));
        if (!datei) return [];
        return [
          {
            tag: 'link',
            attrs: { rel: 'preload', href: `${basis}${datei}`, as: 'font', type: 'font/woff2', crossorigin: '' },
            injectTo: 'head',
          },
        ];
      },
    },
  };
}

/** Fügt die CSP nur im Produktions-Build ein (im Dev-Modus braucht Vite Inline-Styles und -Skripte). */
function cspPlugin(csp: string): Plugin {
  return {
    name: 'urlaubsplaner-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' }],
    },
  };
}

/**
 * Modi:
 *  - "server": lokaler Betrieb mit Express-Server (npm run start / npm run dev)
 *  - "pages":  GitHub-Pages-Build (Browser-Speicher, base /urlaubsplaner/)
 *  - sonst:    Browser-Speicher, base /
 * Umgebungsvariablen VITE_STORAGE_MODE und BASE_PATH haben Vorrang.
 */
export default defineConfig(({ mode }) => {
  // .env-Dateien werden bewusst NICHT automatisch geladen (envDir: false): Gast-Builds und Gast-E2E
  // bleiben so immer ohne Supabase, auch wenn lokal eine .env.local liegt. Sync-Builds bekommen die
  // Variablen ausdrücklich über die Umgebung (npm run dev:sync / build:sync, Sync-E2E, CI).
  const env = { ...loadEnv(mode, false, ''), ...process.env };
  const speicher = env.VITE_STORAGE_MODE ?? (mode === 'server' ? 'server' : 'browser');
  if (speicher !== 'server' && speicher !== 'browser') {
    throw new Error(`VITE_STORAGE_MODE muss "server" oder "browser" sein, nicht "${speicher}".`);
  }
  // Eine ungültige Adresse bricht den Build ab (wirft), statt eine kaputte CSP zu erzeugen
  const csp = erzeugeCsp(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_KEY);
  const base = env.BASE_PATH ?? (mode === 'pages' ? '/urlaubsplaner/' : '/');

  return {
    base,
    envDir: false,
    plugins: [
      react(),
      cspPlugin(csp),
      schriftVorladen(),
      VitePWA({
        // Im Server-Modus (lokal im WLAN) kein Service Worker – dort gleicht die App ständig mit dem Server ab
        disable: speicher === 'server',
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: ['favicon.svg', 'favicon.ico', 'apple-touch-icon-180x180.png'],
        manifest: {
          id: base,
          name: 'Urlaubsplaner',
          short_name: 'Urlaubsplaner',
          description:
            'Urlaub planen mit Brückentag-Finder, Feiertagen und Schulferien für alle Bundesländer. Alle Daten bleiben auf deinem Gerät.',
          lang: 'de',
          dir: 'ltr',
          theme_color: '#FFB088',
          background_color: '#FFF7EE',
          display: 'standalone',
          orientation: 'any',
          start_url: base,
          scope: base,
          categories: ['productivity', 'utilities'],
          icons: [
            { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
            { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest,woff2}'],
          navigateFallback: `${base}index.html`,
          cleanupOutdatedCaches: true,
        },
      }),
    ],
    define: {
      'import.meta.env.VITE_STORAGE_MODE': JSON.stringify(speicher),
    },
    server: {
      host: true,
      port: 5173,
      proxy: speicher === 'server' ? { '/api': `http://localhost:${PORT}` } : undefined,
    },
    preview: {
      port: 4173,
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      // keine Inline-Skripte/Assets als data:-URL → strikte Content-Security-Policy möglich
      assetsInlineLimit: 0,
    },
    test: {
      environment: 'node',
      include: ['src/**/*.test.ts', 'server/**/*.test.ts', 'scripts/**/*.test.ts', 'supabase/**/*.test.ts'],
      // Remote-Tests (echtes Supabase-Projekt, Realtime, flaky) laufen nur über `npm run test:remote`
      exclude: [...configDefaults.exclude, ...(process.argv.some((a) => a.includes('.remote.test')) ? [] : ['**/*.remote.test.ts'])],
    },
  };
});
