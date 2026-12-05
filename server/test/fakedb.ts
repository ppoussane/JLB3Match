import type { Db, Queryable, Row, RunResult } from '../src/db';

type Handler = (params: unknown[]) => Row[] | RunResult | Promise<Row[] | RunResult>;

/**
 * A stand-in for MySQL in HTTP tests: each query is answered by the first handler whose pattern matches
 * the SQL. Unmatched queries fail the test. Every query is recorded.
 */
export class FakeDb implements Db {
  readonly calls: { sql: string; params: unknown[] }[] = [];
  private readonly handlers: [RegExp, Handler][] = [];
  /** Milliseconds each query waits first, like real I/O, so that requests sent at once interleave (0: none). */
  ioDelay = 0;

  on(pattern: RegExp, handler: Handler | Row[] | RunResult): this {
    this.handlers.push([pattern, typeof handler === 'function' ? handler : () => handler]);
    return this;
  }

  private async answer(sql: string, params: unknown[]): Promise<Row[] | RunResult> {
    if (this.ioDelay > 0) await new Promise((resolve) => setTimeout(resolve, this.ioDelay));
    const flat = sql.replace(/\s+/g, ' ').trim();
    this.calls.push({ sql: flat, params });
    const h = this.handlers.find(([re]) => re.test(flat));
    if (!h) throw new Error(`FakeDb: no handler for: ${flat}`);
    return h[1](params);
  }

  async rows<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    const r = await this.answer(sql, params);
    return (Array.isArray(r) ? r : []) as T[];
  }

  async one<T = Row>(sql: string, params: unknown[] = []): Promise<T | undefined> {
    return (await this.rows<T>(sql, params))[0];
  }

  async run(sql: string, params: unknown[] = []): Promise<RunResult> {
    const r = await this.answer(sql, params);
    return Array.isArray(r) ? { insertId: 0, affectedRows: r.length } : r;
  }

  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
    return fn(this);
  }

  withConnection<T>(fn: Parameters<Db['withConnection']>[0]): Promise<T> {
    return fn({ ...this, rows: this.rows.bind(this), one: this.one.bind(this), run: this.run.bind(this), tx: this.tx.bind(this) }) as Promise<T>;
  }

  async close(): Promise<void> {}

  /** SQL of the recorded calls that match. */
  sqlMatching(re: RegExp): { sql: string; params: unknown[] }[] {
    return this.calls.filter((c) => re.test(c.sql));
  }
}
