import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

/**
 * End-to-End-Tests für den gemeinsamen Plan (zwei Nutzer) gegen das ECHTE Supabase-Projekt.
 * Brauchen eine vollständige `.env.local` (siehe .env.example). Ohne sie wird nichts gebaut und
 * jeder Test übersprungen (Exit 0). Eigener Port 4174 und eigener Build-Ordner `dist-sync`,
 * damit der Gast-Build (dist, Port 4173) unberührt bleibt.
 * Lokal wird Microsoft Edge verwendet (PW_CHANNEL wie bei playwright.config.ts).
 */
const NAMEN = [
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_KEY',
  'SYNC_TEST1_EMAIL',
  'SYNC_TEST1_PASSWORT',
  'SYNC_TEST2_EMAIL',
  'SYNC_TEST2_PASSWORT',
];
if (existsSync('.env.local')) process.loadEnvFile('.env.local');
const vorhanden = existsSync('.env.local') && NAMEN.every((n) => process.env[n]?.trim());
if (!vorhanden) {
  console.log('Sync-E2E übersprungen: .env.local fehlt oder ist unvollständig (siehe .env.example).');
}

const kanal = process.env.PW_CHANNEL ?? 'msedge';
const basis = 'http://localhost:4174/urlaubsplaner/';

export default defineConfig({
  testDir: 'e2e-sync',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  // Alle Tests teilen sich die Gruppe __test__, deshalb nie parallel
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: basis,
    channel: kanal || undefined,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    serviceWorkers: 'allow',
  },
  // Nur mit vollständiger .env.local bauen; sonst gar kein Server und alle Tests übersprungen
  webServer: vorhanden
    ? {
        command: 'vite build --mode pages --outDir dist-sync && vite preview --mode pages --outDir dist-sync --port 4174 --strictPort',
        url: basis,
        reuseExistingServer: false,
        timeout: 180_000,
        env: Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined)),
      }
    : undefined,
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 900 } } },
    // Handy-Breite: nur die mit @handy markierten Tests (1 und 4)
    { name: 'handy', grep: /@handy/, use: { viewport: { width: 375, height: 812 } } },
  ],
});
