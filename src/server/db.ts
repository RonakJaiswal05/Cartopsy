/**
 * SQLite through Node's own driver, so there is nothing to compile. All SQL is
 * in this file and in plain ANSI style with ON CONFLICT, which Postgres also
 * speaks; moving means swapping this driver and INTEGER ids for BIGINT.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname } from 'node:path';

export type Db = DatabaseSync;
/** `visiting` opens the database of a server that may be running, so it leaves unfinished work alone. */
export function openDb(path: string, visiting = false): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;
    CREATE TABLE IF NOT EXISTS inspections (
      id TEXT PRIMARY KEY, host TEXT NOT NULL, url TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('queued','running','done','failed')),
      step TEXT, error TEXT, started INTEGER NOT NULL, finished INTEGER, result TEXT
    );
    CREATE INDEX IF NOT EXISTS inspections_host ON inspections (host, started DESC);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS reports (token TEXT PRIMARY KEY, inspection_id TEXT NOT NULL REFERENCES inspections ON DELETE CASCADE, before_id TEXT REFERENCES inspections ON DELETE SET NULL, client TEXT, note TEXT, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS experiments (
      key TEXT PRIMARY KEY, name TEXT NOT NULL, section TEXT NOT NULL, host TEXT, control TEXT NOT NULL, share_b REAL NOT NULL, goal TEXT NOT NULL CHECK (goal IN ('cart','order')),
      base_rate REAL NOT NULL, lift REAL NOT NULL, simulated INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, stopped INTEGER
    );
    CREATE TABLE IF NOT EXISTS experiment_events (
      experiment TEXT NOT NULL REFERENCES experiments ON DELETE CASCADE, visitor TEXT NOT NULL, event TEXT NOT NULL CHECK (event IN ('view','cart','order')), variant TEXT NOT NULL CHECK (variant IN ('a','b')), ts INTEGER NOT NULL,
      PRIMARY KEY (experiment, visitor, event)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS experiment_days (experiment TEXT NOT NULL REFERENCES experiments ON DELETE CASCADE, day INTEGER NOT NULL, an INTEGER, ax INTEGER, bn INTEGER, bx INTEGER, PRIMARY KEY (experiment, day));
    CREATE TABLE IF NOT EXISTS audits (
      inspection_id TEXT PRIMARY KEY REFERENCES inspections ON DELETE CASCADE, status TEXT NOT NULL CHECK (status IN ('waiting','running','done','failed')),
      error TEXT, result TEXT, cost REAL NOT NULL DEFAULT 0, started INTEGER NOT NULL, finished INTEGER
    );
    CREATE TABLE IF NOT EXISTS spending (day TEXT PRIMARY KEY, usd REAL NOT NULL);
    CREATE TABLE IF NOT EXISTS wallets (
      id TEXT PRIMARY KEY, code_hash TEXT NOT NULL UNIQUE, hint TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', credits INTEGER NOT NULL DEFAULT 0 CHECK (credits >= 0),
      granted INTEGER NOT NULL DEFAULT 0, pack TEXT NOT NULL DEFAULT 'starter', until INTEGER, off INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY, wallet TEXT NOT NULL REFERENCES wallets ON DELETE CASCADE, pack TEXT NOT NULL, credits INTEGER NOT NULL, price INTEGER NOT NULL, currency TEXT NOT NULL, provider TEXT NOT NULL,
      ref TEXT, payment TEXT, status TEXT NOT NULL CHECK (status IN ('open','paid','refunded')), created INTEGER NOT NULL, paid_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS orders_ref ON orders (ref);
    CREATE TABLE IF NOT EXISTS unlocks (
      inspection_id TEXT NOT NULL REFERENCES inspections ON DELETE CASCADE, wallet TEXT NOT NULL, at INTEGER NOT NULL, charged INTEGER NOT NULL DEFAULT 0, questions INTEGER NOT NULL DEFAULT 0, cost REAL NOT NULL DEFAULT 0,
      PRIMARY KEY (inspection_id, wallet)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS unlocks_wallet ON unlocks (wallet, at DESC);
  `);
  // Added after the first version. SQLite has no "ADD COLUMN IF NOT EXISTS".
  const columns = new Set((db.prepare('PRAGMA table_info(inspections)').all() as { name: string }[]).map((c) => c.name));
  if (!columns.has('reading')) db.exec('ALTER TABLE inspections ADD COLUMN reading TEXT');
  if (!columns.has('visitor')) db.exec('ALTER TABLE inspections ADD COLUMN visitor INTEGER NOT NULL DEFAULT 0');
  if (!columns.has('asked')) db.exec('ALTER TABLE inspections ADD COLUMN asked TEXT');
  if (!columns.has('summary')) db.exec('ALTER TABLE inspections ADD COLUMN summary TEXT');
  const has = (table: string, column: string) => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column);
  // Whose it is: 'owner', or the id of a wallet.
  if (!has('reports', 'holder')) db.exec("ALTER TABLE reports ADD COLUMN holder TEXT NOT NULL DEFAULT 'owner'");
  // 1 when the reading is open in full without a credit behind it, as for a watched shop.
  if (!has('unlocks', 'open')) db.exec('ALTER TABLE unlocks ADD COLUMN open INTEGER NOT NULL DEFAULT 0');
  if (!has('experiments', 'holder')) db.exec("ALTER TABLE experiments ADD COLUMN holder TEXT NOT NULL DEFAULT 'owner'");
  if (visiting) return db;
  // A restart in the middle of an inspection must not leave it running for ever.
  db.prepare("UPDATE inspections SET status = 'failed', error = 'The server restarted during this inspection.' WHERE status IN ('queued', 'running')").run();
  db.prepare("UPDATE audits SET status = 'failed', error = 'The server restarted during this audit.' WHERE status IN ('waiting', 'running')").run();
  return db;
}
export const newId = (bytes = 9) => randomBytes(bytes).toString('base64url');

export function setting<T>(db: Db, key: string, fallback: T): T {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? JSON.parse(row.value) : fallback;
}
export const saveSetting = (db: Db, key: string, value: unknown) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
