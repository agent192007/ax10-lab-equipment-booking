import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const [webUrl, apiUrl] = process.argv.slice(2).map((value) => new URL(value).origin);
assert.ok(webUrl && apiUrl, 'Pass the frontend and API origins.');

const preflight = await fetch(new URL('/api/settings/booking', apiUrl), {
  method: 'OPTIONS',
  headers: {
    Origin: webUrl,
    'Access-Control-Request-Method': 'PATCH',
    'Access-Control-Request-Headers': 'content-type',
  },
  signal: AbortSignal.timeout(15_000),
});
assert.ok(preflight.ok, `API preflight returned HTTP ${preflight.status}`);
assert.equal(preflight.headers.get('access-control-allow-origin'), webUrl);
assert.match(preflight.headers.get('access-control-allow-methods') ?? '', /\bPATCH\b/);
assert.match(preflight.headers.get('access-control-allow-headers') ?? '', /\bcontent-type\b/i);

const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
try {
  const page = await browser.newPage();
  const catalogUrl = new URL('/api/equipment', apiUrl).href;
  const [catalog, frontend] = await Promise.all([
    page.waitForResponse(catalogUrl, { timeout: 30_000 }),
    page.goto(webUrl),
  ]);
  assert.ok(frontend?.ok(), 'The frontend page did not load');
  assert.ok(catalog.ok(), `Catalog returned HTTP ${catalog.status()}`);
  const equipment = await catalog.json();
  assert.ok(equipment.some(({ name, totalQuantity }) => name === 'Arduino Kit' && totalQuantity === 5));
  assert.ok(equipment.some(({ name, totalQuantity }) => name === 'Oscilloscope' && totalQuantity === 2));
  await page.getByRole('heading', { name: 'Book lab equipment' }).waitFor();
  await page.getByRole('button', { name: 'Arduino Kit', exact: true }).waitFor();
  console.log('Built frontend loaded and displayed the seeded catalog from the API.');
} finally {
  await browser.close();
}
