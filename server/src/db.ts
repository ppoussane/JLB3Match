/**
 * A thin layer over a mysql2 pool: plain SQL with `?` placeholders, transactions, and a dedicated
 * connection for work that needs one session (named locks).
 */
import mysql from 'mysql2/promise';
import type { DbConfig } from './config';

export type Row = Record<string, unknown>;

export interface RunResult {
  insertId: number;
  affectedRows: number;
}

export interface Queryable {
  rows<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T = Row>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<RunResult>;
}

export interface Db extends Queryable {
  /** Runs `fn` in a transaction; rolls back if it throws. Tries again on deadlocks. */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  /** Runs `fn` on one connection (for GET_LOCK and friends). */
  withConnection<T>(fn: (q: Queryable & { tx<U>(fn: (q: Queryable) => Promise<U>): Promise<U> }) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

type Executor = Pick<mysql.Pool, 'query'>;

function wrap(ex: Executor): Queryable {
  return {
    async rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      const [rows] = await ex.query(sql, params);
      return rows as T[];
    },
    async one<T>(sql: string, params: unknown[] = []): Promise<T | undefined> {
      const [rows] = await ex.query(sql, params);
      return (rows as T[])[0];
    },
    async run(sql: string, params: unknown[] = []): Promise<RunResult> {
      const [res] = await ex.query(sql, params);
      const r = res as mysql.ResultSetHeader;
      return { insertId: Number(r.insertId ?? 0), affectedRows: Number(r.affectedRows ?? 0) };
    },
  };
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * How often a transaction is tried. A deadlock (1213) is over the moment one side gives way, but when many players finish
 * a run on the same level at once, those that try again right away meet again: hence the short random wait. A lock that
 * wasn't let go in time (1205) has cost 50 seconds already.
 */
const triesFor = (e: unknown): number => ({ 1213: 10, 1205: 3 })[(e as { errno?: number })?.errno ?? 0] ?? 1;

async function inTransaction<T>(conn: mysql.PoolConnection, fn: (q: Queryable) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    await conn.beginTransaction();
    try {
      const result = await fn(wrap(conn));
      await conn.commit();
      return result;
    } catch (e) {
      await conn.rollback().catch(() => undefined);
      if (attempt >= triesFor(e)) throw e;
      await sleep(Math.random() * 15 * attempt);
    }
  }
}

export function createDb(cfg: DbConfig): Db {
  const pool = mysql.createPool({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    charset: 'utf8mb4_0900_ai_ci',
    // Dates are stored as UTC.
    timezone: 'Z',
    decimalNumbers: true,
    supportBigNumbers: true,
    connectionLimit: 10,
    maxIdle: 4,
    idleTimeout: 60_000,
    enableKeepAlive: true,
    connectTimeout: 10_000,
  });
  // CURRENT_TIMESTAMP defaults use the session time zone: keep it UTC too.
  pool.on('connection', (conn: unknown) => {
    (conn as { query(sql: string): unknown }).query("SET time_zone = '+00:00'");
  });
  const q = wrap(pool);
  return {
    ...q,
    async tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
      const conn = await pool.getConnection();
      try {
        return await inTransaction(conn, fn);
      } finally {
        conn.release();
      }
    },
    async withConnection(fn) {
      const conn = await pool.getConnection();
      try {
        return await fn({ ...wrap(conn), tx: (inner) => inTransaction(conn, inner) });
      } finally {
        conn.release();
      }
    },
    close: () => pool.end(),
  };
}

/** Waits for the database (the container may still be starting). */
export async function waitForDb(db: Db, log: (msg: string) => void, attempts = 60): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      await db.one('SELECT 1 AS ok');
      return;
    } catch (e) {
      if (i >= attempts) throw e;
      const err = e as { code?: string; message?: string };
      log(`Database not ready (${err.code ?? err.message ?? 'error'}), retrying (${i}/${attempts})...`);
      await sleep(Math.min(5000, 500 * i));
    }
  }
}
