import postgres from 'postgres';

const g = globalThis as unknown as { __sql?: postgres.Sql; __schema?: Promise<void> };

function client(): postgres.Sql {
  if (!g.__sql) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw new Error('DATABASE_URL mangler (Postgres-forbindelse)');
    g.__sql = postgres(url, { max: 5, idle_timeout: 20, prepare: false, onnotice: () => {} });
  }
  return g.__sql;
}

/** Returnerer databaseforbindelsen og sørger for, at tabellerne findes. */
export async function db(): Promise<postgres.Sql> {
  const sql = client();
  g.__schema ??= sql.unsafe(`
    CREATE TABLE IF NOT EXISTS lists (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE lists ADD COLUMN IF NOT EXISTS user_id INTEGER NOT NULL DEFAULT 0;
    CREATE INDEX IF NOT EXISTS lists_user ON lists(user_id);
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS leads (
      id SERIAL PRIMARY KEY,
      list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
      name TEXT NOT NULL DEFAULT '',
      company TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      extra TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'new',
      notes TEXT NOT NULL DEFAULT '',
      attempts INTEGER NOT NULL DEFAULT 0,
      last_called_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS leads_list ON leads(list_id);
    CREATE TABLE IF NOT EXISTS calls (
      id SERIAL PRIMARY KEY,
      lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
      call_sid TEXT,
      outcome TEXT NOT NULL,
      duration_sec INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS phone_links (
      user_id INTEGER PRIMARY KEY,
      seq INTEGER NOT NULL DEFAULT 0,
      phone TEXT,
      label TEXT NOT NULL DEFAULT '',
      requested_at TIMESTAMPTZ,
      picked_at TIMESTAMPTZ,
      dialed_at TIMESTAMPTZ,
      ended_at TIMESTAMPTZ,
      duration_sec INTEGER,
      phone_seen_at TIMESTAMPTZ,
      desk_seen_at TIMESTAMPTZ
    );
  `).then(() => undefined, (e) => { g.__schema = undefined; throw e; });
  await g.__schema;
  return sql;
}

export const STATUSES = [
  'new', 'no_answer', 'busy', 'callback', 'not_interested', 'meeting', 'sale', 'wrong_number',
] as const;
