// Apply SQL migrations in /drizzle to DATABASE_URL (drizzle-orm migrator).
import path from 'node:path';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set. Add it to .env.local.');
  process.exit(1);
}

const isLocal = /localhost|127\.0\.0\.1/.test(url);
const pool = new Pool({
  connectionString: url,
  max: 2,
  ssl: isLocal ? undefined : { rejectUnauthorized: false },
});
const db = drizzle(pool);

try {
  await migrate(db, { migrationsFolder: path.join(process.cwd(), 'drizzle') });
  console.log('Migrations applied.');
} catch (e) {
  console.error('Migration failed:', e);
  process.exitCode = 1;
} finally {
  await pool.end();
}
