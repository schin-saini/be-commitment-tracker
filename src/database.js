import pg from "pg";

const { Pool } = pg;
let pool;

export function createConnectionString(env = process.env) {
  const rawUrl = (env.DB_URL || env.DATABASE_URL)?.trim();
  if (!rawUrl) {
    throw new Error("DB_URL or DATABASE_URL must be set to connect to PostgreSQL.");
  }

  let url;
  try {
    const connectionUrl = /^[a-z][a-z\d+.-]*:\/\//i.test(rawUrl)
      ? rawUrl
      : `postgresql://${rawUrl}`;
    url = new URL(connectionUrl);
  } catch {
    throw new Error("DB_URL must contain a valid PostgreSQL host and database.");
  }

  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname ||
    url.pathname === "" ||
    url.pathname === "/"
  ) {
    throw new Error("DB_URL must contain a valid PostgreSQL host and database.");
  }

  const username = env.DB_USER_NAME || decodeURIComponent(url.username);
  const password = env.DB_PASSWORD || decodeURIComponent(url.password);

  if (!username || !password) {
    throw new Error("DB_USER_NAME and DB_PASSWORD must be set for PostgreSQL.");
  }

  if (env.DB_PORT) {
    const port = Number(env.DB_PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("DB_PORT must be a valid port number.");
    }
    url.port = String(port);
  }

  url.username = username;
  url.password = password;

  return url.toString();
}

export function getPool() {
  if (!pool) {
    pool = new Pool({ connectionString: createConnectionString() });
  }

  return pool;
}

export async function initializeDatabase() {
  const database = getPool();

  await database.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY,
      email TEXT NOT NULL
    )
  `);

  await database.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique_idx
    ON users (LOWER(email))
  `);

  await database.query(`
    CREATE TABLE IF NOT EXISTS categories (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL
    )
  `);

  await database.query(`
    DO $migration$
    BEGIN
      IF to_regclass('commitments') IS NOT NULL THEN
        ALTER TABLE commitments
        DROP CONSTRAINT IF EXISTS commitments_user_id_category_id_fkey;

        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint
          WHERE conrelid = to_regclass('commitments')
            AND conname = 'commitments_category_id_fkey'
        ) THEN
          ALTER TABLE commitments
          ADD CONSTRAINT commitments_category_id_fkey
          FOREIGN KEY (category_id) REFERENCES categories(id);
        END IF;
      END IF;
    END
    $migration$;
  `);

  await database.query(`
    DROP INDEX IF EXISTS categories_user_name_unique_idx
  `);

  await database.query(`
    ALTER TABLE categories
    DROP COLUMN IF EXISTS user_id
  `);

  await database.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS categories_name_unique_idx
    ON categories (LOWER(name))
  `);
}

