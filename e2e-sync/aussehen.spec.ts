// Aussehen der Sync-Oberfläche: Screenshots (hell/dunkel, 375/1280 px) und Maßprüfung (44 px, kein Überlauf).
// Läuft gegen das echte Supabase-Projekt (test1). „Konto löschen“ wird nur geöffnet, nie bestätigt.
// Bilder landen in e2e/screenshots/ (git-ignoriert). Starten: npm run test:e2e:sync
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  assistent,
  envVorhanden,
  gastPlanAnlegen,
  geheZu,
  legeBlockAn,
  leereTestgruppe,
  neuerNutzer,
  JAHR,
  syncText,
  warteAufSynchron,
  type Nutzer,
} from './hilfen';

test.skip(!envVorhanden, 'übersprungen: .env.local fehlt oder ist unvollständig');

const BILDER = 'e2e/screenshots';
const BREITEN = [375, 1280] as const;
const SCHEMEN = ['light', 'dark'] as const;

let nutzer: Nutzer | null = null;
test.beforeEach(async () => {
  await leereTestgruppe();
});
test.afterEach(async () => {
  await nutzer?.context.close().catch(() => undefined);
  nutzer = null;
});
test.afterAll(async () => {
  if (envVorhanden) await leereTestgruppe();
});

async function bild(page: Page, name: string, breite: number, schema: string, ganzeSeite = false) {
  await page.screenshot({ path: `${BILDER}/sync-${breite}-${schema}-${name}.png`, fullPage: ganzeSeite });
}

/** Alle sichtbaren Buttons, Button-Links, Zusammenfassungen und Eingabefelder (ohne Kästchen/Radios) mindestens 44 px hoch; kein Überlauf */
async function pruefeMasse(page: Page, bereich: Locator, breite: number, was: string) {
  const zu = await bereich.evaluate((wurzel) => {
    const kurz: string[] = [];
    const sel = 'button, a.btn, a[role="button"], summary, input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea';
    for (const el of wurzel.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      const stil = getComputedStyle(el);
      if (r.width <= 2 || r.height <= 2 || stil.visibility === 'hidden' || stil.display === 'none') continue;
      if (r.height < 43.5) kurz.push(`${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute('name') || '').trim().slice(0, 40)}" ${r.height.toFixed(1)}px`);
    }
    return kurz;
  });
  expect(zu, `${was}: zu niedrige Klickflächen`).toEqual([]);
  if (breite === 375) {
    const ueberlauf = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(ueberlauf, `${was}: horizontaler Überlauf`).toBeLessThanOrEqual(0);
  }
}

for (const breite of BREITEN) {
  for (const schema of SCHEMEN) {
    test(`Aussehen ${breite} px, ${schema}`, async ({ browser, baseURL }) => {
      nutzer = await neuerNutzer(browser, { baseURL, viewport: { width: breite, height: 812 } });
      const { page, context } = nutzer;
      await page.emulateMedia({ colorScheme: schema, reducedMotion: 'reduce' });
      await gastPlanAnlegen(page, 'Gast Aussehen');

      // Abgemeldet: Login-Formular
      await geheZu(page, 'konto');
      await expect(page.getByRole('heading', { name: 'Anmelden', exact: true })).toBeVisible();
      await bild(page, '1-konto-abgemeldet', breite, schema, true);
      await pruefeMasse(page, page.locator('main, body').first(), breite, 'Konto abgemeldet');
      await page.getByText('Kennwort vergessen?').click();
      await bild(page, '1b-konto-vergessen', breite, schema, true);

      // Anmelden; Übernahme-Dialog erscheint von selbst
      await page.getByLabel('E-Mail').fill(process.env.SYNC_TEST1_EMAIL!.trim());
      await page.getByLabel('Kennwort', { exact: true }).fill(process.env.SYNC_TEST1_PASSWORT!.trim());
      await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
      const uebernahme = page.getByRole('dialog', { name: 'Lokale Pläne übernehmen' });
      await expect(uebernahme).toBeVisible({ timeout: 30_000 });
      await expect(uebernahme.getByText('Einen Moment …')).toBeHidden();
      await bild(page, '4-uebernahme-dialog', breite, schema);
      await pruefeMasse(page, uebernahme, breite, 'Übernahme-Dialog');
      await uebernahme.getByRole('button', { name: 'Nicht jetzt', exact: true }).click();
      await expect(uebernahme).toBeHidden();

      // Angemeldet: Konto-Seite (erst nach einem Plan erreichbar)
      await assistent(page, 'Gemeinsam');
      await geheZu(page, 'konto');
      await expect(page.getByRole('heading', { name: 'Dein Konto' })).toBeVisible();
      await warteAufSynchron(page);
      await bild(page, '2-konto-angemeldet', breite, schema, true);
      await pruefeMasse(page, page.locator('main, body').first(), breite, 'Konto angemeldet');

      // Konto-löschen-Dialog: nur öffnen
      await page.getByRole('button', { name: 'Konto löschen', exact: true }).click();
      const loeschen = page.getByRole('dialog', { name: 'Konto löschen' });
      await expect(loeschen).toBeVisible();
      await bild(page, '5-konto-loeschen-dialog', breite, schema);
      await pruefeMasse(page, loeschen, breite, 'Konto-löschen-Dialog');
      await expect(loeschen.getByRole('button', { name: 'Konto endgültig löschen' })).toBeDisabled();
      await loeschen.getByRole('button', { name: 'Abbrechen' }).click();
      await expect(loeschen).toBeHidden();

      // Sync-Status: synchron, dann offline mit wartender Änderung
      await geheZu(page, 'bloecke');
      await warteAufSynchron(page);
      await bild(page, '3a-sync-synchron', breite, schema);
      await context.setOffline(true);
      await legeBlockAn(page, 'Offline-Block', `${JAHR}-08-03`, `${JAHR}-08-07`);
      await expect(syncText(page)).toHaveText(/^Offline/);
      await bild(page, '3b-sync-offline', breite, schema);
      await context.setOffline(false);
      await warteAufSynchron(page);
    });
  }
}
