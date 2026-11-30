import { test, expect } from '@playwright/test';

test('editor recalculates prices, shipment quantity, VAT and AT COST; preview has no costs', async ({ page }) => {
  await page.goto('/demo');
  await expect(page.getByTestId('revenue')).toHaveText('$1,135.00');
  await page.getByLabel('Giá bán dòng 1', { exact: true }).fill('500');
  await expect(page.getByTestId('revenue')).toHaveText('$1,295.00');
  await page.getByLabel('Số container', { exact: true }).fill('3');
  await expect(page.getByLabel('Số lượng dòng 1', { exact: true })).toHaveValue('3');
  await page.getByLabel('AT COST dòng 1', { exact: true }).check();
  await expect(page.getByTestId('revenue')).toHaveText('$420.00');
  await page.getByRole('button', { name: 'Xem bản khách / PDF' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Export PDF' })).toBeVisible();
  const document = dialog.getByRole('article');
  await expect(document).not.toContainText(/Giá mua|Giá vốn|Lợi nhuận|Margin/);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
});

test('LCL applies min CBM; EXW validation blocks preview until pickup entered', async ({ page }) => {
  await page.goto('/demo');
  await page.getByLabel('Loại lô hàng', { exact: true }).selectOption('LCL');
  await page.getByLabel('Thể tích (CBM)', { exact: true }).fill('0.4');
  await expect(page.getByLabel('Số lượng dòng 1', { exact: true })).toHaveValue('1');
  await page.getByLabel('Incoterm', { exact: true }).selectOption('EXW');
  await page.getByRole('button', { name: 'Xem bản khách / PDF' }).click();
  await expect(page.getByText('EXW cần địa chỉ lấy hàng')).toBeVisible();
  await page.getByLabel('Địa chỉ lấy hàng EXW', { exact: false }).fill('123 Shanghai Warehouse');
  await page.getByRole('button', { name: 'Xem bản khách / PDF' }).click();
  await expect(page.getByRole('dialog')).toContainText('123 Shanghai Warehouse');
  await expect(page.getByRole('dialog')).toContainText('1 CBM');
});

test('customer response has no private payload, print clones only document and renders A4', async ({ page, context }, testInfo) => {
  const response = await page.goto('/demo/customer');
  const html = await response!.text();
  expect(html).not.toMatch(/buying_unit_price|buying_amount|profit_usd|margin_pct|purchasing@example.com/);
  await expect(page.getByRole('article')).toBeVisible();
  await page.evaluate(() => { (window as Window & { __printed?: boolean }).__printed = false; });
  // Intercept the iframe's native print dialog while retaining react-to-print cloning.
  await page.evaluate(() => {
    const createElement = document.createElement.bind(document);
    document.createElement = ((tagName: string, options?: ElementCreationOptions) => {
      const element = createElement(tagName, options);
      if (tagName === 'iframe') element.addEventListener('load', () => {
        const frame = element as HTMLIFrameElement;
        if (frame.contentWindow) frame.contentWindow.print = () => {
          const result = window as Window & { __printed?: boolean; __printedHtml?: string };
          result.__printedHtml = frame.contentDocument?.documentElement.outerHTML;
          result.__printed = true;
        };
      });
      return element;
    }) as typeof document.createElement;
  });
  await page.getByRole('button', { name: 'Export PDF' }).click();
  await expect.poll(() => page.evaluate(() => (window as Window & { __printed?: boolean }).__printed)).toBe(true);
  const printed = await page.evaluate(() => (window as Window & { __printedHtml?: string }).__printedHtml!);
  expect(printed).toContain('size: A4 portrait');
  expect(printed).not.toMatch(/buying_unit_price|profit_usd|margin_pct|editor-grid/);
  expect(printed).toContain('quote-document');
  const printPage = await context.newPage();
  await printPage.setContent(printed.replace('<head>', '<head><base href="http://127.0.0.1:3000">'), { waitUntil: 'networkidle' });
  const pdf = await printPage.pdf({ path: testInfo.outputPath('customer-quote.pdf'), format: 'A4', preferCSSPageSize: true, printBackground: true });
  await printPage.emulateMedia({ media: 'print' });
  await printPage.screenshot({ path: testInfo.outputPath('customer-print.png'), fullPage: true });
  expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  expect((pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
  await printPage.close();
});

test('editor remains usable on a narrow screen and invalid public tokens return 404', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/demo');
  await expect(page.getByRole('heading', { name: 'DEMO-2026-001' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.goto('/demo/customer');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const response = await page.goto('/q/not-a-token');
  expect(response?.status()).toBe(404);
});
