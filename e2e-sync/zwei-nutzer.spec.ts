// Zwei Nutzer, ein gemeinsamer Plan: gleichzeitig, offline, Übernahme, Abmelden.
// Läuft gegen das echte Supabase-Projekt und nur mit vollständiger .env.local (sonst: übersprungen).
// Starten: npm run test:e2e:sync
import { expect, test, type Browser } from '@playwright/test';
import {
  anmelden,
  assistent,
  blockKarte,
  envVorhanden,
  geheZu,
  gastPlanAnlegen,
  JAHR,
  legeBlockAn,
  leereTestgruppe,
  neuerNutzer,
  offlineText,
  SYNCHRON,
  syncText,
  warteAufSynchron,
  type Nutzer,
} from './hilfen';

test.skip(!envVorhanden, 'übersprungen: .env.local fehlt oder ist unvollständig');

const PLAN = 'Gemeinsam';
const VON1 = `${JAHR}-08-03`;
const VON2 = `${JAHR}-09-07`;
const VON3 = `${JAHR}-10-12`;
/** Sync-Änderungen sollen laut Plan innerhalb von 15 s ankommen; etwas Luft für das Handy-Projekt */
const SYNC_FRIST = 20_000;

const offene: Nutzer[] = [];

test.beforeEach(async () => {
  await leereTestgruppe();
});

test.afterEach(async () => {
  for (const n of offene.splice(0)) await n.context.close().catch(() => undefined);
});

test.afterAll(async () => {
  if (envVorhanden) await leereTestgruppe();
});

type Ansicht = { baseURL: string | undefined; viewport: { width: number; height: number } | null };

async function nutzer(browser: Browser, ansicht: Ansicht): Promise<Nutzer> {
  const n = await neuerNutzer(browser, ansicht);
  offene.push(n);
  return n;
}

/** Beide Nutzer mit Gast-Plan angemeldet (Übernahme abgelehnt), Gruppe noch leer */
async function beideAngemeldet(browser: Browser, ansicht: Ansicht): Promise<{ a: Nutzer; b: Nutzer }> {
  const a = await nutzer(browser, ansicht);
  const b = await nutzer(browser, ansicht);
  await gastPlanAnlegen(a.page, 'Gast A');
  await anmelden(a.page, 1);
  await gastPlanAnlegen(b.page, 'Gast B');
  await anmelden(b.page, 2);
  return { a, b };
}

/** Wie `beideAngemeldet`, dazu legt A den Plan „Gemeinsam“ mit drei Blöcken an; B sieht ihn auf der Blockseite */
async function beideMitPlan(browser: Browser, ansicht: Ansicht): Promise<{ a: Nutzer; b: Nutzer }> {
  const { a, b } = await beideAngemeldet(browser, ansicht);
  await assistent(a.page, PLAN);
  await legeBlockAn(a.page, 'Alpha', VON1, `${JAHR}-08-07`);
  await legeBlockAn(a.page, 'Beta', VON2, `${JAHR}-09-11`);
  await legeBlockAn(a.page, 'Gamma', VON3, `${JAHR}-10-16`);
  await expect(b.page.locator('.plan-titel')).toHaveText(PLAN, { timeout: SYNC_FRIST });
  await geheZu(b.page, 'bloecke');
  await expect(b.page.locator('li.block-karte')).toHaveCount(3, { timeout: SYNC_FRIST });
  await warteAufSynchron(a.page);
  await warteAufSynchron(b.page);
  return { a, b };
}

test('1. A legt den Plan per Startassistent an, B sieht ihn ohne Neuladen', { tag: '@handy' }, async ({ browser, baseURL, viewport }) => {
  const { a, b } = await beideAngemeldet(browser, { baseURL, viewport });
  // Beide sehen noch den Startassistenten (leere Gruppe)
  await expect(b.page.getByRole('heading', { name: 'Willkommen beim Urlaubsplaner' })).toBeVisible();
  await assistent(a.page, PLAN);
  await expect(b.page.locator('.plan-titel')).toHaveText(PLAN, { timeout: SYNC_FRIST });
  await expect(b.page.getByRole('heading', { name: 'Willkommen beim Urlaubsplaner' })).toBeHidden();
  await warteAufSynchron(a.page);
  await warteAufSynchron(b.page);
});

test('2. A ändert die Notiz, B gleichzeitig den Status: beide sehen beides', async ({ browser, baseURL, viewport }) => {
  const { a, b } = await beideMitPlan(browser, { baseURL, viewport });
  const kartenA = blockKarte(a.page, VON1);
  const kartenB = blockKarte(b.page, VON1);
  const chipB = kartenB.getByRole('button', { name: /^Antragsstatus Alex:/ });
  const vorher = await chipB.getAttribute('aria-label');

  await Promise.all([kartenA.getByLabel('Notiz').fill('Notiz von A'), chipB.click()]);
  const nachher = await chipB.getAttribute('aria-label');
  expect(nachher).not.toBe(vorher);

  await expect(kartenA.getByLabel('Notiz')).toHaveValue('Notiz von A', { timeout: SYNC_FRIST });
  await expect(kartenB.getByLabel('Notiz')).toHaveValue('Notiz von A', { timeout: SYNC_FRIST });
  await expect(kartenA.getByRole('button', { name: /^Antragsstatus Alex:/ })).toHaveAttribute('aria-label', nachher!, { timeout: SYNC_FRIST });
  await expect(chipB).toHaveAttribute('aria-label', nachher!);
});

test('3. Beide ändern den Namen desselben Blocks, B als Zweiter: beide sehen den Namen von B', async ({ browser, baseURL, viewport }) => {
  const { a, b } = await beideMitPlan(browser, { baseURL, viewport });
  const nameA = blockKarte(a.page, VON1).getByLabel('Anlass');
  const nameB = blockKarte(b.page, VON1).getByLabel('Anlass');

  await nameA.fill('Name von A');
  // B ändert erst, nachdem A angekommen ist: B hat dann sicher die spätere Uhrzeit
  await expect(nameB).toHaveValue('Name von A', { timeout: SYNC_FRIST });
  await nameB.fill('Name von B');

  await expect(nameA).toHaveValue('Name von B', { timeout: SYNC_FRIST });
  await expect(nameB).toHaveValue('Name von B');
});

test('4. B ändert und löscht offline, A ändert einen anderen Block: danach sind beide gleich', { tag: '@handy' }, async ({ browser, baseURL, viewport }) => {
  const { a, b } = await beideMitPlan(browser, { baseURL, viewport });

  await b.context.setOffline(true);
  await blockKarte(b.page, VON1).getByLabel('Notiz').fill('Notiz von B');
  await blockKarte(b.page, VON2).getByRole('button', { name: 'Löschen' }).click();
  await expect(blockKarte(b.page, VON2)).toHaveCount(0);
  await expect(syncText(b.page)).toHaveText(offlineText(2));

  await blockKarte(a.page, VON3).getByLabel('Notiz').fill('Notiz von A');
  await warteAufSynchron(a.page);

  await b.context.setOffline(false);
  await warteAufSynchron(b.page);

  for (const { page } of [a, b]) {
    await expect(page.locator('li.block-karte')).toHaveCount(2, { timeout: SYNC_FRIST });
    await expect(blockKarte(page, VON2)).toHaveCount(0);
    await expect(blockKarte(page, VON1).getByLabel('Notiz')).toHaveValue('Notiz von B', { timeout: SYNC_FRIST });
    await expect(blockKarte(page, VON3).getByLabel('Notiz')).toHaveValue('Notiz von A', { timeout: SYNC_FRIST });
  }
});

test('5. B lädt offline neu: der Plan ist da (lokale Datenbank und Service Worker)', async ({ browser, baseURL, viewport }) => {
  const { b } = await beideMitPlan(browser, { baseURL, viewport });
  // Wie im Gast-Test: erst warten, bis der Service Worker aktiv ist
  await b.page.waitForFunction(async () => Boolean((await navigator.serviceWorker.ready).active), null, { timeout: 15_000 });

  await b.context.setOffline(true);
  await b.page.reload();
  await expect(b.page.locator('.plan-titel')).toHaveText(PLAN);
  await expect(b.page.locator('li.block-karte')).toHaveCount(3);
  await expect(blockKarte(b.page, VON1)).toBeVisible();
  await b.context.setOffline(false);
});

test('6. Gast-Plan wird nach dem Login übernommen, ein zweites Mal Übernehmen ändert nichts', async ({ browser, baseURL, viewport }) => {
  const a = await nutzer(browser, { baseURL, viewport });
  await gastPlanAnlegen(a.page, 'Gastplan');
  await anmelden(a.page, 1, 'uebernehmen');
  await expect(a.page.locator('.plan-titel')).toHaveText('Gastplan', { timeout: SYNC_FRIST });
  await warteAufSynchron(a.page);

  await geheZu(a.page, 'konto');
  await a.page.getByRole('button', { name: 'Lokale Pläne übernehmen' }).click();
  const dialog = a.page.getByRole('dialog', { name: 'Lokale Pläne übernehmen' });
  await expect(dialog).toContainText('Gibt es schon im gemeinsamen Plan');
  await dialog.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await expect(dialog).toBeHidden();
  await warteAufSynchron(a.page);

  // Kein zweiter Plan, kein Umschalter
  await expect(a.page.locator('#plan-wahl')).toHaveCount(0);
  await expect(a.page.locator('.plan-titel')).toHaveText('Gastplan');
  await expect(syncText(a.page)).toHaveText(SYNCHRON);
});

test('7. Abmelden mit wartender Änderung zeigt die Warnung', async ({ browser, baseURL, viewport }) => {
  const { b } = await beideMitPlan(browser, { baseURL, viewport });

  // Offline bleibt die Änderung sicher im Ausgang
  await b.context.setOffline(true);
  await blockKarte(b.page, VON1).getByLabel('Notiz').fill('Wartet noch');
  await expect(syncText(b.page)).toHaveText(offlineText(1));

  await geheZu(b.page, 'konto');
  await b.page.getByRole('button', { name: 'Abmelden', exact: true }).click();
  const warnung = b.page.getByRole('alert').filter({ hasText: 'Es gibt noch Änderungen, die nicht gesendet sind.' });
  await expect(warnung).toBeVisible();
  await expect(warnung.getByRole('button', { name: 'Erst synchronisieren' })).toBeVisible();
  await expect(warnung.getByRole('button', { name: /Trotzdem abmelden/ })).toBeVisible();
  await b.context.setOffline(false);
});

test('8. Kontext ohne Login sieht keine Pläne der anderen, der Startassistent erscheint', async ({ browser, baseURL, viewport }) => {
  await beideMitPlan(browser, { baseURL, viewport });
  const c = await nutzer(browser, { baseURL, viewport });
  await c.page.goto('./');
  await expect(c.page.getByRole('heading', { name: 'Willkommen beim Urlaubsplaner' })).toBeVisible();
  await expect(c.page.getByText(PLAN)).toHaveCount(0);
  await expect(c.page.locator('.sync-status')).toHaveCount(0);
});
