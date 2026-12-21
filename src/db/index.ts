import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const maxConns = process.env.VERCEL ? 3 : 10;
    const useExternalUrl = Boolean(process.env.DATABASE_URL && !process.env.SQL_HOST);
    global._postgresPool = useExternalUrl
      ? new Pool({
          connectionString: process.env.DATABASE_URL,
          ssl: { rejectUnauthorized: false },
          max: maxConns,
          connectionTimeoutMillis: 15000,
          idleTimeoutMillis: 30000,
          keepAlive: true,
        })
      : new Pool({
          host: process.env.SQL_HOST,
          port: process.env.SQL_PORT ? Number(process.env.SQL_PORT) : undefined,
          user: process.env.SQL_USER,
          password: process.env.SQL_PASSWORD,
          database: process.env.SQL_DB_NAME,
          ssl: process.env.SQL_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
          max: maxConns,
          connectionTimeoutMillis: 15000,
          idleTimeoutMillis: 30000,
          keepAlive: true,
        });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
