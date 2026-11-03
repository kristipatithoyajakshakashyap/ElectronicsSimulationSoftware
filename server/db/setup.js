// `npm run db:setup`: create the database (if missing) and its tables. Run it again any time; it changes
// nothing that already exists.
import { readFile } from 'node:fs/promises';
import { makePool, dbHelp } from './pool.js';

export async function setupDatabase(name = process.env.PGDATABASE || 'openbench') {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`Invalid database name "${name}"`);
  const admin = makePool('postgres');
  try {
    const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (!rowCount) {
      await admin.query(`CREATE DATABASE ${name}`);
      console.log(`[db] created database ${name}`);
    }
  } finally {
    await admin.end();
  }
  const db = makePool(name);
  try {
    await db.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
    console.log(`[db] ${name}: tables ready (users, sessions, projects)`);
  } finally {
    await db.end();
  }
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('setup.js')) {
  setupDatabase().catch((e) => {
    console.error(`[db] setup failed: ${dbHelp(e)}`);
    process.exit(1);
  });
}
