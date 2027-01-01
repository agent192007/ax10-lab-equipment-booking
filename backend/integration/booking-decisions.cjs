require('reflect-metadata');

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { test } = require('node:test');
const { NestFactory } = require('@nestjs/core');
const { Client } = require('pg');
const { AppModule } = require('../dist/app.module');

const migrations = [
  '001_create_equipment.sql',
  '002_create_booking.sql',
  '003_create_booking_settings.sql',
];

async function waitForBothApprovals(observer, applicationName) {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    const { rows } = await observer.query(
      'SELECT count(*)::integer AS waiting FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = $2',
      [applicationName, 'Lock'],
    );
    if (rows[0].waiting === 2) return;
    await delay(25);
  }
  throw new Error('Both approval requests did not reach the equipment lock.');
}

test('booking decisions against PostgreSQL', { timeout: 45_000 }, async (t) => {
  const connectionString = process.env.TEST_DATABASE_URL;
  assert.ok(connectionString, 'Set TEST_DATABASE_URL to a PostgreSQL database for integration tests.');

  const schema = 'ax10_decisions_' + randomUUID().replaceAll('-', '');
  const setup = new Client({ connectionString });
  await setup.connect();

  let schemaCreated = false;
  let database;
  let app;
  try {
    await setup.query('CREATE SCHEMA ' + schema);
    schemaCreated = true;

    const databaseUrl = new URL(connectionString);
    databaseUrl.searchParams.set('options', '-c search_path=' + schema);
    database = new Client({ connectionString: databaseUrl.href });
    await database.connect();
    for (const migration of migrations) {
      await database.query(await readFile(join(__dirname, '..', 'database', migration), 'utf8'));
    }

    databaseUrl.searchParams.set('application_name', schema);
    process.env.DATABASE_URL = databaseUrl.href;
    process.env.LAB_TIME_ZONE = 'Asia/Kolkata';
    app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    app.setGlobalPrefix('api');
    await app.listen(0, '127.0.0.1');
    const baseUrl = 'http://127.0.0.1:' + app.getHttpServer().address().port + '/api';

    const { rows: [{ id: equipmentId }] } = await database.query(
      "INSERT INTO equipment (name, total_quantity) VALUES ('Integration kit', 1) RETURNING id",
    );
    const slot = 15 * 60_000;
    const futureStart = Math.ceil((Date.now() + 86_400_000) / slot) * slot;
    const submit = async (studentRegNo, start = futureStart) => {
      const response = await fetch(baseUrl + '/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          equipmentId, studentRegNo, studentName: 'Test Student', quantity: 1,
          startTime: new Date(start).toISOString(), endTime: new Date(start + slot).toISOString(),
        }),
        signal: AbortSignal.timeout(12_000),
      });
      assert.equal(response.status, 201, await response.clone().text());
      const booking = await response.json();
      assert.equal(booking.status, 'PENDING');
      return booking.id;
    };
    const decide = (id, action) => fetch(baseUrl + '/bookings/' + id + '/' + action, {
      method: 'PATCH', signal: AbortSignal.timeout(12_000),
    });

    await t.test('simultaneous approvals reserve the last kit only once', async () => {
      const firstId = await submit('RACE001');
      const secondId = await submit('RACE002');
      let approvals;
      await database.query('BEGIN');
      try {
        await database.query('SELECT id FROM equipment WHERE id = $1 FOR UPDATE', [equipmentId]);
        approvals = Promise.allSettled([decide(firstId, 'approve'), decide(secondId, 'approve')]);
        await waitForBothApprovals(setup, schema);
      } finally {
        await database.query('ROLLBACK');
      }

      const results = await approvals;
      assert.ok(results.every(({ status }) => status === 'fulfilled'));
      const responses = results.map(({ value }) => value);
      assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
      const approved = await responses.find(({ status }) => status === 200).json();
      assert.equal(approved.status, 'APPROVED');
      const conflict = await responses.find(({ status }) => status === 409).json();
      assert.equal(conflict.code, 'INSUFFICIENT_AVAILABILITY');
      assert.deepEqual(conflict.details, { available: 0 });

      const { rows } = await database.query('SELECT status FROM booking WHERE equipment_id = $1 ORDER BY status', [equipmentId]);
      assert.deepEqual(rows.map(({ status }) => status), ['APPROVED', 'PENDING']);
    });

    await t.test('an approval and rejection for the same request produce one decision', async () => {
      const bookingId = await submit('RACE003', futureStart + slot);
      const responses = await Promise.all([decide(bookingId, 'approve'), decide(bookingId, 'reject')]);
      assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
      const winner = await responses.find(({ status }) => status === 200).json();
      const conflict = await responses.find(({ status }) => status === 409).json();
      assert.equal(conflict.code, 'BOOKING_ALREADY_DECIDED');
      assert.equal(conflict.details.status, winner.status);
    });

    await t.test('an expired request can be rejected and a decided request stays decided', async () => {
      const { rows: [{ id }] } = await database.query(
        "INSERT INTO booking (equipment_id, student_reg_no, student_name, quantity, start_time, end_time) " +
        "VALUES ($1, 'EXPIRED', 'Test Student', 1, now() - interval '1 day', now() - interval '23 hours') RETURNING id",
        [equipmentId],
      );
      const approval = await decide(id, 'approve');
      assert.equal(approval.status, 409);
      assert.equal((await approval.json()).code, 'BOOKING_START_PASSED');

      const rejection = await decide(id, 'reject');
      assert.equal(rejection.status, 200);
      assert.equal((await rejection.json()).status, 'REJECTED');
      const repeatedDecision = await decide(id, 'reject');
      assert.equal(repeatedDecision.status, 409);
      assert.equal((await repeatedDecision.json()).code, 'BOOKING_ALREADY_DECIDED');
    });

    await t.test('student status lookup verifies details and returns only the status', async () => {
      const id = await submit('STATUS-01');
      const lookup = (bookingId, studentRegNo, studentName = '  test student  ') =>
        fetch(baseUrl + '/bookings/' + bookingId + '/status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ studentName, studentRegNo }),
        });

      const pending = await lookup(id, ' status-01 ');
      assert.equal(pending.status, 200);
      assert.equal(pending.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await pending.json(), { status: 'PENDING' });

      const wrongRegistration = await lookup(id, 'incorrect');
      const wrongName = await lookup(id, 'STATUS-01', 'Wrong name');
      const unknown = await lookup(randomUUID(), 'STATUS-01');
      for (const result of [wrongRegistration, wrongName, unknown]) {
        assert.equal(result.status, 404);
        assert.deepEqual(await result.json(), {
          code: 'BOOKING_NOT_FOUND', message: 'No booking matched those details.',
        });
      }

      await database.query(
        "UPDATE booking SET start_time = now() - interval '1 hour' WHERE id = $1",
        [id],
      );
      assert.deepEqual(await (await lookup(id, 'STATUS-01')).json(), { status: 'EXPIRED' });
    });

    await t.test('invalid and unknown booking IDs return structured errors', async () => {
      const invalid = await decide('invalid', 'approve');
      assert.equal(invalid.status, 400);
      assert.equal((await invalid.json()).code, 'INVALID_BOOKING_ID');
      const missing = await decide(randomUUID(), 'reject');
      assert.equal(missing.status, 404);
      assert.equal((await missing.json()).code, 'BOOKING_NOT_FOUND');
    });
  } finally {
    try {
      if (app) await app.close();
      if (database) await database.end();
      if (schemaCreated) await setup.query('DROP SCHEMA ' + schema + ' CASCADE');
    } finally {
      await setup.end();
    }
  }
});
