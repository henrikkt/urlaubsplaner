// Hilfen für die Sync-E2E-Tests (zwei Nutzer gegen das echte Supabase-Projekt)
import { existsSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

const NAMEN = [
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_KEY',
  'SYNC_TEST1_EMAIL',
  'SYNC_TEST1_PASSWORT',
  'SYNC_TEST2_EMAIL',
  'SYNC_TEST2_PASSWORT',
];
if (existsSync('.env.local')) process.loadEnvFile('.env.local');
export const envVorhanden = existsSync('.env.local') && NAMEN.every((n) => process.env[n]?.trim());
const env = (n: string) => (process.env[n] ?? '').trim();

/** Planungsjahr der Tests: nächstes Jahr, damit der Assistent es anbietet */
export const JAHR = new Date().getFullYear() + 1;

/** Texte der Sync-Anzeige (siehe src/components/syncStatusText.ts) */
export const SYNCHRON = 'Synchron ✓';
export const offlineText = (n: number) => (n === 1 ? 'Offline – 1 Änderung wartet' : `Offline – ${n} Änderungen warten`);

/** Testgruppe `__test__` als test1 leeren (test3 wird vom Kurztest gelöscht, deshalb nie benutzen) */
export async function leereTestgruppe(): Promise<void> {
  const sb = createClient(env('VITE_SUPABASE_URL'), env('VITE_SUPABASE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error: e1 } = await sb.auth.signInWithPassword({ email: env('SYNC_TEST1_EMAIL'), password: env('SYNC_TEST1_PASSWORT') });
  if (e1) throw new Error('Anmeldung test1 für das Aufräumen fehlgeschlagen');
  const { error } = await sb.rpc('testgruppe_leeren');
  await sb.auth.signOut();
  if (error) throw new Error(`testgruppe_leeren fehlgeschlagen: ${error.message}`);
}

export interface Nutzer {
  context: BrowserContext;
  page: Page;
}

/** Frischer Kontext (leerer Speicher, wie ein privates Fenster); Rückfragen („wirklich löschen?“) werden bestätigt */
export async function neuerNutzer(
  browser: Browser,
  optionen: { baseURL?: string; viewport?: { width: number; height: number } | null },
): Promise<Nutzer> {
  const context = await browser.newContext({
    baseURL: optionen.baseURL,
    viewport: optionen.viewport ?? undefined,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    serviceWorkers: 'allow',
  });
  const page = await context.newPage();
  page.on('dialog', (d) => void d.accept());
  return { context, page };
}

/** Hash-Navigation ohne Neuladen (geht auch offline) */
export async function geheZu(page: Page, route: string): Promise<void> {
  await page.evaluate((r) => {
    window.location.hash = `#/${r}`;
  }, route);
}

/** Text der Sync-Anzeige in der Kopfzeile */
export function syncText(page: Page) {
  return page.locator('.sync-status-text');
}

/**
 * Startassistent durchlaufen: zwei Personen (Alex, Sam), NRW, alle Vorschläge abgewählt,
 * damit nur Blöcke existieren, die der Test selbst anlegt.
 */
export async function assistent(page: Page, planName: string): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Willkommen beim Urlaubsplaner' })).toBeVisible();
  await page.getByLabel('Planungsjahr').selectOption(String(JAHR));
  await page.getByLabel('Name des Plans').fill(planName);
  await page.getByLabel('Bundesland').selectOption('NW');
  await page.getByRole('button', { name: 'Weiter →' }).click();

  await page.getByRole('radio', { name: /Wir zu zweit/ }).click();
  await page.getByLabel('Name Person 1').fill('Alex');
  await page.getByLabel('Name Person 2').fill('Sam');
  await page.getByRole('button', { name: 'Weiter →' }).click();

  await expect(page.getByRole('heading', { name: 'Urlaub von Sam' })).toBeVisible();
  await page.getByRole('button', { name: 'Weiter →' }).click();

  await page.getByRole('button', { name: 'Überspringen →' }).click();
  await expect(page.getByRole('heading', { name: `Vorschläge für ${JAHR}` })).toBeVisible();
  // Immer den ersten angehakten Kasten abwählen: `.all()` liefert nth(i)-Locatoren, die nach jedem
  // Abwählen auf ein anderes (oder gar kein) Element zeigen würden
  const angehakt = page.locator('.vorschlag input:checked');
  for (let i = 0; i < 50 && (await angehakt.count()) > 0; i++) await angehakt.first().uncheck();
  await expect(angehakt).toHaveCount(0);
  await page.getByRole('button', { name: 'Plan anlegen', exact: true }).click();
  await expect(page.locator('.plan-titel')).toHaveText(planName);
}

/** Gast-Plan im Browser anlegen (nötig, weil „Konto“ erst mit einem Plan erreichbar ist) */
export async function gastPlanAnlegen(page: Page, planName: string): Promise<void> {
  await page.goto('./');
  await assistent(page, planName);
}

/**
 * Über die Konto-Seite anmelden (Nutzer `nr` aus .env.local). Ein Gast-Plan muss vorher existieren.
 * Nach dem ersten Abgleich erscheint der Übernahme-Dialog: `uebernahme` bestimmt, was damit passiert.
 */
export async function anmelden(page: Page, nr: 1 | 2, uebernahme: 'ablehnen' | 'uebernehmen' = 'ablehnen'): Promise<void> {
  await geheZu(page, 'konto');
  await page.getByLabel('E-Mail').fill(env(`SYNC_TEST${nr}_EMAIL`));
  await page.getByLabel('Kennwort', { exact: true }).fill(env(`SYNC_TEST${nr}_PASSWORT`));
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'Lokale Pläne übernehmen' });
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('button', { name: uebernahme === 'ablehnen' ? 'Nicht jetzt' : 'Übernehmen', exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** Block über „+ Neuer Block“ anlegen (Seite „Urlaubsblöcke“) */
export async function legeBlockAn(page: Page, name: string, von: string, bis: string): Promise<void> {
  await geheZu(page, 'bloecke');
  await page.getByRole('button', { name: '+ Neuer Block' }).click();
  const dialog = page.getByRole('dialog', { name: 'Neuer Urlaubsblock' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Anlass').fill(name);
  await dialog.getByLabel('Von').fill(von);
  await dialog.getByLabel('Bis').fill(bis);
  await dialog.getByRole('button', { name: 'Block anlegen' }).click();
  await expect(dialog).toBeHidden();
  await expect(blockKarte(page, von)).toBeVisible();
}

/** Karte eines Blocks, erkannt am Von-Datum (ändert sich in den Tests nie) */
export function blockKarte(page: Page, von: string) {
  return page.locator('li.block-karte').filter({ has: page.locator(`input[value="${von}"]`) });
}

/** Warten, bis die Anzeige „Synchron ✓“ zeigt */
export async function warteAufSynchron(page: Page): Promise<void> {
  await expect(syncText(page)).toHaveText(SYNCHRON);
}
