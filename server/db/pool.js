// One PostgreSQL connection pool for the server, configured from .env (PGHOST, PGPORT, PGUSER, PGPASSWORD,
// PGDATABASE). `pg` reads those variables itself; only the defaults are set here.
import pg from 'pg';

export function makePool(database = process.env.PGDATABASE || 'openbench') {
  return new pg.Pool({
    host: process.env.PGHOST || 'localhost',
    port: Number(process.env.PGPORT) || 5432,
    user: process.env.PGUSER || 'postgres',
    password: process.env.PGPASSWORD,
    database,
    max: 10,
  });
}

/** Plain-language help for the usual first-run database problems (printed by the server and db:setup). */
export function dbHelp(err) {
  const m = String(err?.message || err);
  if (!process.env.PGPASSWORD && /password|SASL|authentication/i.test(m)) {
    return 'No database password set. Open the .env file in the project folder and put your PostgreSQL password\n'
      + '(the one you use to log in to pgAdmin) after PGPASSWORD=, save it, then run the command again.';
  }
  if (/password authentication failed|SASL/i.test(m)) return 'PostgreSQL refused the password. Check PGUSER and PGPASSWORD in .env (your pgAdmin login).';
  if (/ECONNREFUSED|ENOTFOUND|connect/i.test(m)) return `Cannot reach PostgreSQL at ${process.env.PGHOST || 'localhost'}:${process.env.PGPORT || 5432}. Is the PostgreSQL service running? Check PGHOST / PGPORT in .env.`;
  if (/does not exist/i.test(m) && /database/i.test(m)) return 'The database is not created yet. Run: npm run db:setup';
  if (/relation .* does not exist/i.test(m)) return 'The tables are not created yet. Run: npm run db:setup';
  return m;
}
