import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Sql } from './db';

/**
 * Tiny migration runner: applies every *.sql file in `dir` (sorted by name) that isn't yet
 * recorded in the `migrations` table. Each file runs in its own transaction.
 * An advisory lock keeps two server instances from migrating at the same time.
 */
export async function migrate(sql: Sql, dir: string, log = console.log): Promise<string[]> {
  const applied: string[] = [];
  await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(72110431)`;
    await tx`
      CREATE TABLE IF NOT EXISTS migrations (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`;
    const done = new Set((await tx<{ name: string }[]>`SELECT name FROM migrations`).map((r) => r.name));
    const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      if (done.has(file)) continue;
      const text = await readFile(join(dir, file), 'utf8');
      await tx.savepoint(async (sp) => {
        await sp.unsafe(text);
        await sp`INSERT INTO migrations (name) VALUES (${file})`;
      });
      applied.push(file);
      log(`[migrate] applied ${file}`);
    }
  });
  return applied;
}
