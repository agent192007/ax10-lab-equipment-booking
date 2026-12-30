import { readFile } from 'node:fs/promises';
import pg from 'pg';

const connectionString = process.env.DATABASE_URL;
const sqlFiles = process.argv.slice(2);

if (!connectionString) {
  throw new Error('Set DATABASE_URL before running the database setup.');
}

const client = new pg.Client({ connectionString });

try {
  await client.connect();

  for (const sqlFile of sqlFiles) {
    const sql = await readFile(sqlFile, 'utf8');
    await client.query(sql);
    console.log(`Applied ${sqlFile}`);
  }
} finally {
  await client.end();
}
