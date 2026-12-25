import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

const globalForDb = globalThis as unknown as {
  __aoPool?: Pool;
  __aoDb?: NodePgDatabase<typeof schema>;
};

export class DbConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DbConfigError';
  }
}

function getPoolInternal(): Pool {
  if (globalForDb.__aoPool) return globalForDb.__aoPool;
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new DbConfigError(
      'DATABASE_URL is not set. Copy .env.example to .env.local and add your Neon Postgres connection string.',
    );
  }
  const isLocal = /localhost|127\.0\.0\.1/.test(url);
  globalForDb.__aoPool = new Pool({
    connectionString: url,
    max: 5,
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
    allowExitOnIdle: true,
  });
  return globalForDb.__aoPool;
}

export function getDb(): NodePgDatabase<typeof schema> {
  if (!globalForDb.__aoDb) {
    globalForDb.__aoDb = drizzle(getPool(), { schema });
  }
  return globalForDb.__aoDb;
}

export function isDbConfigError(e: unknown): e is DbConfigError {
  return e instanceof DbConfigError;
}

export function getPool(): Pool {
  return getPoolInternal();
}
