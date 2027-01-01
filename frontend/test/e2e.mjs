import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium, devices } from 'playwright';
import { createServer } from 'vite';

const backend = new URL('../../backend/', import.meta.url);
const fromBackend = createRequire(new URL('package.json', backend));
const zone = 'Asia/Kolkata';
const labCalendar = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });

function daysFromToday(days) {
  const parts = labCalendar.formatToParts(new Date());
  const part = (type) => Number(parts.find((entry) => entry.type === type).value);
  return new Date(Date.UTC(part('year'), part('month') - 1, part('day') + days)).toISOString().slice(0, 10);
}

const slot = (page, time) => page.getByRole('button', { name: new RegExp(`^${time} to `) });
const row = (page, registration) => page.getByRole('article', { name: new RegExp(`, ${registration}$`) });
const detail = (page, registration) => page.getByRole('region', { name: new RegExp(`Selected request from .+, ${registration}$`) });

async function selectRequest(page, registration) {
  await row(page, registration).getByRole('button').click();
  await detail(page, registration).waitFor();
  return detail(page, registration);
}

async function waitForStatus(locator, enabled) {
  await locator.waitFor();
  await locator.locator(`xpath=self::*[${enabled ? 'not(@disabled)' : '@disabled'}]`).waitFor();
}

async function nextDates(page, count) {
  for (let index = 0; index < count; index += 1) await page.getByRole('button', { name: 'Next date' }).click();
}

async function beginOvernight(page, daysAhead) {
  await page.getByRole('button', { name: 'Oscilloscope', exact: true }).click();
  await nextDates(page, daysAhead);
  await page.getByRole('button', { name: 'Evening' }).click();
  await slot(page, '23:45').click();
  await page.getByRole('button', { name: 'Next date' }).click();
  await slot(page, '00:00').click();
}

async function submit(page, name, registration) {
  await page.getByLabel('Student name').fill(name);
  await page.getByLabel('Registration number').fill(registration);
  const result = page.waitForResponse((response) => response.url().endsWith('/api/bookings') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Submit request' }).click();
  const response = await result;
  const payload = await response.text();
  assert.equal(response.status(), 201, payload);
  const booking = JSON.parse(payload);
  assert.equal(booking.studentRegNo, registration);
  assert.equal(booking.status, 'PENDING');
  assert.equal(Date.parse(booking.endTime) - Date.parse(booking.startTime), 30 * 60_000);
  assert.notEqual(labCalendar.format(new Date(booking.startTime)), labCalendar.format(new Date(booking.endTime)));
  await page.getByRole('heading', { name: 'Pending approval' }).waitFor();
  await page.getByText(booking.id, { exact: true }).waitFor();
  return booking;
}

async function approve(page, registration) {
  await (await selectRequest(page, registration)).getByRole('button', { name: 'Approve' }).click();
  await row(page, registration).waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Approved', exact: true }).click();
  await row(page, registration).getByText('Approved', { exact: true }).waitFor();
}

async function setDuration(page, hours) {
  await page.getByRole('link', { name: 'Booking settings' }).filter({ visible: true }).click();
  await page.getByLabel('Maximum booking duration').fill(String(hours));
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText(`Saved ${hours} hours.`, { exact: true }).waitFor();
}

async function screenshot(page, filename) {
  const directory = process.env.AX10_SCREENSHOT_DIR;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: join(directory, filename), fullPage: true });
}

test('Phase 5 against the NestJS API and PostgreSQL', { timeout: 150_000 }, async (t) => {
  const env = new URL('.env', backend);
  if (!process.env.TEST_DATABASE_URL && existsSync(env)) process.loadEnvFile(env);
  const connectionString = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  assert.ok(connectionString, 'Set TEST_DATABASE_URL or configure backend/.env.');
  const schema = `ax10_ui_${randomUUID().replaceAll('-', '')}`;
  const { Client } = fromBackend('pg');
  const db = new Client({ connectionString });
  await db.connect();
  let created = false;
  let api;
  let vite;
  let browser;

  try {
    await db.query(`CREATE SCHEMA ${schema}`);
    created = true;
    const isolated = new URL(connectionString);
    isolated.searchParams.set('options', `-c search_path=${schema}`);
    const schemaDb = new Client({ connectionString: isolated.href });
    await schemaDb.connect();
    try {
      const files = ['001_create_equipment.sql', '002_create_booking.sql', '003_create_booking_settings.sql', 'seed_equipment.sql'];
      for (const file of files) await schemaDb.query(await readFile(new URL(`database/${file}`, backend), 'utf8'));
    } finally {
      await schemaDb.end();
    }
    process.env.DATABASE_URL = isolated.href;
    process.env.LAB_TIME_ZONE = zone;
    fromBackend('reflect-metadata');
    const { NestFactory } = fromBackend('@nestjs/core');
    const { AppModule } = fromBackend('./dist/app.module.js');
    api = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    api.setGlobalPrefix('api');
    await api.listen(0, '127.0.0.1');
    const apiOrigin = `http://127.0.0.1:${api.getHttpServer().address().port}`;
    process.env.AX10_API_TARGET = apiOrigin;
    vite = await createServer({ server: { host: '127.0.0.1', port: 0 } });
    await vite.listen();
    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
    const desktop = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' });
    const mobile = await browser.newPage({ ...devices['iPhone 13'], colorScheme: 'dark' });
    const pageErrors = [];
    for (const page of [desktop, mobile]) {
      page.setDefaultTimeout(8_000);
      page.on('pageerror', (error) => pageErrors.push(error.message));
    }

    async function call(path, expected = 200, options) {
      const response = await fetch(`${apiOrigin}/api${path}`, { ...options, signal: AbortSignal.timeout(8_000) });
      assert.equal(response.status, expected, await response.clone().text());
      return response.json();
    }

    const catalog = await call('/equipment');
    const oscilloscope = catalog.find((entry) => entry.name === 'Oscilloscope');
    const arduino = catalog.find((entry) => entry.name === 'Arduino Kit');

    function fixture(id, quantity, registration, day, start, end) {
      return call('/bookings', 201, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ equipmentId: id, quantity, studentRegNo: registration, studentName: `Sample ${registration}`,
          startTime: `${day}T${start}:00+05:30`, endTime: `${day}T${end}:00+05:30` }),
      });
    }

    await t.test('extends and trims either edge of a range and restores it after changing dates', async () => {
      await desktop.goto(origin);
      await nextDates(desktop, 1);
      await desktop.getByRole('button', { name: 'Evening' }).click();
      for (const time of ['18:15', '18:00', '18:30', '18:45']) await slot(desktop, time).click();
      await desktop.getByText(/at 18:00$/).waitFor();
      await desktop.getByText(/at 19:00$/).waitFor();
      for (const [away, back] of [['Next date', 'Previous date'], ['Previous date', 'Next date']]) {
        await desktop.getByRole('button', { name: away }).click();
        await desktop.getByRole('button', { name: 'Morning' }).click();
        await desktop.getByRole('button', { name: back }).click();
        assert.equal(await desktop.getByRole('button', { name: 'Evening' }).getAttribute('aria-pressed'), 'true');
        for (const time of ['18:00', '18:15', '18:30', '18:45']) {
          await slot(desktop, time).waitFor();
          assert.equal(await slot(desktop, time).getAttribute('aria-pressed'), 'true');
        }
      }
      await slot(desktop, '18:15').click();
      await desktop.getByText(/at 18:15$/).waitFor();
      await desktop.getByText(/at 19:00$/).waitFor();
      await slot(desktop, '18:30').click();
      await desktop.getByText(/at 18:45$/).waitFor();
      for (const time of ['18:00', '18:45']) assert.equal(await slot(desktop, time).getAttribute('aria-pressed'), 'false');
      for (const time of ['18:15', '18:30']) assert.equal(await slot(desktop, time).getAttribute('aria-pressed'), 'true');
    });

    await t.test('desktop books overnight, approves and saves the duration limit', async () => {
      await desktop.goto(origin);
      await desktop.getByRole('heading', { name: 'Book lab equipment' }).waitFor();
      await desktop.getByRole('button', { name: 'Dark mode' }).click();
      assert.equal(await desktop.locator('html').getAttribute('data-theme'), 'dark');
      await beginOvernight(desktop, 1);
      assert.equal(await desktop.locator('.slot').count(), 24);
      assert.equal(await desktop.locator('.timeline-row').count(), 2);
      await desktop.getByText(/at 23:45/).waitFor();
      await desktop.getByText(/at 00:15/).waitFor();
      await desktop.getByRole('button', { name: 'Light mode' }).click();
      await screenshot(desktop, 'AX10-live-student-desktop.png');
      await desktop.getByRole('button', { name: 'Dark mode' }).click();
      await submit(desktop, 'Desktop Sample', '00123');
      await desktop.getByRole('button', { name: 'Admin', exact: true }).click();
      assert.equal(await desktop.getByRole('button', { name: 'Pending', exact: true }).getAttribute('aria-pressed'), 'true');
      await approve(desktop, '00123');
      await setDuration(desktop, 0.25);
      assert.equal((await call('/settings/booking')).maxBookingHours, 0.25);
      await desktop.reload();
      await desktop.getByRole('button', { name: 'Light mode' }).waitFor();
      assert.equal(await desktop.locator('html').getAttribute('data-theme'), 'dark');
    });

    await t.test('phone layout enforces the cap and quantity, then submits and approves overnight', async () => {
      const stock = await fixture(oscilloscope.id, 1, 'STOCK', daysFromToday(4), '00:00', '00:15');
      await call(`/bookings/${stock.id}/approve`, 200, { method: 'PATCH' });
      await mobile.goto(origin);
      await mobile.getByRole('button', { name: 'Light mode' }).waitFor();
      assert.equal(await mobile.locator('html').getAttribute('data-theme'), 'dark');
      await mobile.getByRole('button', { name: 'Overnight' }).click();
      await waitForStatus(slot(mobile, '00:00'), false);
      await beginOvernight(mobile, 3);
      await mobile.getByText('Choose a range of 15 min or less.').waitFor();
      await mobile.getByRole('button', { name: 'Admin', exact: true }).click();
      await setDuration(mobile, 1.5);
      await mobile.getByRole('button', { name: 'Student', exact: true }).click();
      await beginOvernight(mobile, 3);
      await mobile.getByRole('button', { name: 'Increase quantity' }).click();
      await waitForStatus(slot(mobile, '00:00'), false);
      await mobile.getByText(/previous range is unavailable/).waitFor();
      await mobile.getByRole('button', { name: 'Decrease quantity' }).click();
      await waitForStatus(slot(mobile, '00:00'), true);
      await mobile.getByRole('button', { name: 'Previous date' }).click();
      await mobile.getByRole('button', { name: 'Evening' }).click();
      await slot(mobile, '23:45').click();
      await mobile.getByRole('button', { name: 'Next date' }).click();
      await slot(mobile, '00:00').click();
      assert.equal(await mobile.locator('.slot').count(), 24);
      const reviewLink = mobile.getByRole('link', { name: 'Review booking' });
      await reviewLink.waitFor();
      await mobile.setViewportSize({ width: 320, height: 720 });
      assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await reviewLink.click();
      assert.equal(await mobile.evaluate(() => document.activeElement?.id), 'review-title');
      await mobile.setViewportSize(devices['iPhone 13'].viewport);
      await screenshot(mobile, 'AX10-live-student-mobile.png');
      await submit(mobile, 'Mobile Sample', '00456');
      await mobile.getByRole('button', { name: 'Admin', exact: true }).click();
      await approve(mobile, '00456');
      await mobile.getByRole('button', { name: 'Student', exact: true }).click();
      await mobile.getByRole('button', { name: 'Oscilloscope', exact: true }).click();
      await nextDates(mobile, 4);
      await mobile.getByRole('button', { name: 'Overnight' }).click();
      await waitForStatus(slot(mobile, '00:00'), false);
    });

    await t.test('simultaneous approvals show the losing request inline and it can be rejected', async () => {
      await fixture(arduino.id, arduino.totalQuantity, 'RACE-A', daysFromToday(5), '12:00', '12:30');
      await fixture(arduino.id, arduino.totalQuantity, 'RACE-B', daysFromToday(5), '12:00', '12:30');
      await Promise.all([desktop.goto(`${origin}/?view=requests`), mobile.goto(`${origin}/?view=requests`)]);
      const results = await Promise.all([[desktop, 'RACE-A'], [mobile, 'RACE-B']].map(async ([page, registration]) => {
        const result = page.waitForResponse((response) => response.url().endsWith('/approve') && response.request().method() === 'PATCH');
        await (await selectRequest(page, registration)).getByRole('button', { name: 'Approve' }).click();
        return { page, registration, status: (await result).status() };
      }));
      assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
      const loser = results.find(({ status }) => status === 409);
      await detail(loser.page, loser.registration).getByText('0 units available. Requested 5.').waitFor();
      await row(loser.page, loser.registration).getByText('Pending', { exact: true }).waitFor();
      await row(loser.page, results.find(({ status }) => status === 200).registration).waitFor({ state: 'detached' });
      assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await screenshot(loser.page, 'AX10-live-admin-conflict.png');
      await detail(loser.page, loser.registration).getByRole('button', { name: 'Reject' }).click();
      await row(loser.page, loser.registration).waitFor({ state: 'detached' });
      await loser.page.getByRole('button', { name: 'Rejected', exact: true }).click();
      await row(loser.page, loser.registration).getByText('Rejected', { exact: true }).waitFor();
    });

    assert.deepEqual(pageErrors, []);
  } finally {
    try {
      await Promise.all([browser?.close(), vite?.close(), api?.close()]);
    } finally {
      try {
        if (created) await db.query(`DROP SCHEMA ${schema} CASCADE`);
      } finally {
        await db.end();
      }
    }
  }
});
