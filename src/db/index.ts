import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const databaseUrl = process.env['DATABASE_URL'];
    const poolConfig = databaseUrl
      ? { connectionString: databaseUrl }
      : {
          host: process.env['SQL_HOST'] || process.env['PGHOST'],
          user: process.env['SQL_USER'] || process.env['PGUSER'],
          password: process.env['SQL_PASSWORD'] || process.env['PGPASSWORD'],
          database: process.env['SQL_DB_NAME'] || process.env['PGDATABASE'],
          port: process.env['PGPORT'] ? Number(process.env['PGPORT']) : undefined,
        };

    global._postgresPool = new Pool({
      ...poolConfig,
      max: 15,
      min: 0,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 20000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    });

    global._postgresPool.on('error', (err) => {
      const msg = err?.message || '';
      if (
        msg.includes('Connection terminated unexpectedly') ||
        msg.includes('ECONNRESET') ||
        msg.includes('terminating connection')
      ) {
        // Expected when Cloud SQL / proxy closes an idle socket; pg.Pool evicts and replaces it automatically.
        return;
      }
      console.error('Unexpected SQL pool client error:', err);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });
