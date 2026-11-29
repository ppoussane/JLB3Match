import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Queryable } from './db';

/** Splits a migration file into statements: `;` at the end of a line ends one. `--` comment lines are dropped. */
export function splitSql(text: string): string[] {
  const out: string[] = [];
  let current: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*--/.test(line) || (current.length === 0 && line.trim() === '')) continue;
    current.push(line);
    if (/;\s*$/.test(line)) {
      const stmt = current.join('\n').trim().replace(/;\s*$/, '').trim();
      if (stmt) out.push(stmt);
      current = [];
    }
  }
  const rest = current.join('\n').trim();
  if (rest) out.push(rest);
  return out;
}

export const MIGRATION_RE = /^(\d{3,})_[\w-]+\.sql$/;

/** Migration files in order. */
export async function migrationFiles(dir: string): Promise<string[]> {
  const names = (await readdir(dir)).filter((n) => MIGRATION_RE.test(n));
  return names.sort((a, b) => Number(MIGRATION_RE.exec(a)![1]) - Number(MIGRATION_RE.exec(b)![1]) || a.localeCompare(b));
}

/**
 * Applies the migrations that haven't run yet, in order, and records each one in schema_migrations.
 * Call it on a single connection while holding the migration lock (see index.ts).
 */
export async function migrate(q: Queryable, dir: string, log: (msg: string) => void): Promise<string[]> {
  await q.run(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name VARCHAR(190) NOT NULL,
       applied_at DATETIME(3) NOT NULL,
       PRIMARY KEY (name)
     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
  );
  const done = new Set((await q.rows<{ name: string }>('SELECT name FROM schema_migrations')).map((r) => r.name));
  const applied: string[] = [];
  for (const file of await migrationFiles(dir)) {
    if (done.has(file)) continue;
    log(`Applying migration ${file}`);
    const statements = splitSql(await readFile(path.join(dir, file), 'utf8'));
    for (const sql of statements) await q.run(sql);
    await q.run('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)', [file, new Date()]);
    applied.push(file);
  }
  return applied;
}
