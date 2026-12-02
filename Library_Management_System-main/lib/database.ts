import { neon } from "@neondatabase/serverless"

function getSql() {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) {
    throw new Error("DATABASE_URL must be configured.")
  }
  return neon(databaseUrl)
}

export const sql = getSql()

let schemaReady: Promise<void> | null = null

export function ensureDatabaseSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await Promise.all([
        (async () => {
          await sql`
            CREATE TABLE IF NOT EXISTS books (
              id INTEGER PRIMARY KEY,
              title TEXT NOT NULL,
              author TEXT NOT NULL,
              genre TEXT NOT NULL DEFAULT 'Uncategorized',
              year INTEGER NOT NULL,
              status TEXT NOT NULL CHECK (status IN ('Available', 'Checked Out')),
              borrowed_date TEXT,
              cover_image_key TEXT,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              borrow_count INTEGER NOT NULL DEFAULT 0 CHECK (borrow_count >= 0)
            )
          `
          await sql`
            ALTER TABLE books
              ADD COLUMN IF NOT EXISTS genre TEXT NOT NULL DEFAULT 'Uncategorized',
              ADD COLUMN IF NOT EXISTS borrowed_date TEXT,
              ADD COLUMN IF NOT EXISTS cover_image_key TEXT,
              ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              ADD COLUMN IF NOT EXISTS borrow_count INTEGER NOT NULL DEFAULT 0,
              ADD COLUMN IF NOT EXISTS title TEXT,
              ADD COLUMN IF NOT EXISTS author TEXT,
              ADD COLUMN IF NOT EXISTS year INTEGER,
              ADD COLUMN IF NOT EXISTS status TEXT
          `
          await sql`UPDATE books SET status = 'Available' WHERE status IS NULL`
          await sql`ALTER TABLE books ALTER COLUMN status SET NOT NULL`
        })(),
        (async () => {
          await sql`
            CREATE TABLE IF NOT EXISTS patrons (
              id INTEGER PRIMARY KEY,
              name TEXT NOT NULL,
              password_salt TEXT,
              password_hash TEXT,
              password_iterations INTEGER
            )
          `
          await sql`
            ALTER TABLE patrons
              ADD COLUMN IF NOT EXISTS password_salt TEXT,
              ADD COLUMN IF NOT EXISTS password_hash TEXT,
              ADD COLUMN IF NOT EXISTS password_iterations INTEGER
          `
        })(),
      ])

      await Promise.all([
        (async () => {
          await sql`
            CREATE TABLE IF NOT EXISTS transaction_history (
              id BIGSERIAL PRIMARY KEY,
              transaction_type TEXT NOT NULL CHECK (transaction_type IN ('arrival', 'removal', 'borrow', 'return', 'extend', 'patron_add', 'patron_remove')),
              book_id INTEGER,
              book_title TEXT,
              patron_id INTEGER,
              patron_name TEXT,
              extension_days INTEGER,
              quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
              occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
          `
          // Replacing the constraint and applying compatible columns stays atomic.
          await sql`
            ALTER TABLE transaction_history
              DROP CONSTRAINT IF EXISTS transaction_history_transaction_type_check,
              ADD CONSTRAINT transaction_history_transaction_type_check
                CHECK (transaction_type IN ('arrival', 'removal', 'borrow', 'return', 'extend', 'patron_add', 'patron_remove')),
              ALTER COLUMN book_id DROP NOT NULL,
              ALTER COLUMN book_title DROP NOT NULL,
              ADD COLUMN IF NOT EXISTS extension_days INTEGER
          `
          await Promise.all([
            sql`CREATE INDEX IF NOT EXISTS transaction_history_occurred_at_idx ON transaction_history (occurred_at DESC)`,
            sql`CREATE INDEX IF NOT EXISTS transaction_history_patron_name_idx ON transaction_history (LOWER(patron_name))`,
          ])
        })(),
        (async () => {
          await sql`
            CREATE TABLE IF NOT EXISTS loans (
              patron_id INTEGER NOT NULL REFERENCES patrons(id) ON DELETE RESTRICT,
              book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE RESTRICT,
              PRIMARY KEY (patron_id, book_id),
              borrowed_date TIMESTAMP NOT NULL,
              due_return_date DATE NOT NULL,
              extended_at TIMESTAMP
            )
          `
          await sql`
            ALTER TABLE loans
              ADD COLUMN IF NOT EXISTS borrowed_date TIMESTAMP,
              ADD COLUMN IF NOT EXISTS due_return_date DATE,
              ADD COLUMN IF NOT EXISTS extended_at TIMESTAMP
          `
        })(),
        (async () => {
          await sql`
            CREATE TABLE IF NOT EXISTS borrow_requests (
              id BIGSERIAL PRIMARY KEY,
              book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
              patron_id INTEGER NOT NULL REFERENCES patrons(id) ON DELETE CASCADE,
              status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
              requested_days INTEGER NOT NULL DEFAULT 14 CHECK (requested_days BETWEEN 1 AND 14),
              requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              processed_at TIMESTAMPTZ
            )
          `
          await sql`
            ALTER TABLE borrow_requests
            ADD COLUMN IF NOT EXISTS requested_days INTEGER NOT NULL DEFAULT 14,
            DROP CONSTRAINT IF EXISTS borrow_requests_status_check,
            ADD CONSTRAINT borrow_requests_status_check
              CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
            DROP CONSTRAINT IF EXISTS borrow_requests_requested_days_check,
            ADD CONSTRAINT borrow_requests_requested_days_check
              CHECK (requested_days BETWEEN 1 AND 14)
          `
          await Promise.all([
            sql`
              CREATE UNIQUE INDEX IF NOT EXISTS borrow_requests_one_pending_per_patron_book_idx
              ON borrow_requests (book_id, patron_id)
              WHERE status = 'pending'
            `,
            sql`CREATE INDEX IF NOT EXISTS borrow_requests_queue_idx ON borrow_requests (book_id, requested_at, id) WHERE status = 'pending'`,
          ])
        })(),
      ])

      await sql`
        CREATE TABLE IF NOT EXISTS book_ratings (
          book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
          patron_id INTEGER NOT NULL REFERENCES patrons(id) ON DELETE CASCADE,
          rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (book_id, patron_id)
        )
      `

      await sql`
        UPDATE books b
        SET status = CASE
              WHEN EXISTS (SELECT 1 FROM loans l WHERE l.book_id = b.id) THEN 'Checked Out'
              ELSE b.status
            END,
            borrow_count = CASE
              WHEN b.borrow_count = 0
                AND (b.status = 'Checked Out' OR EXISTS (SELECT 1 FROM loans l WHERE l.book_id = b.id))
              THEN 1
              ELSE b.borrow_count
            END
        WHERE EXISTS (SELECT 1 FROM loans l WHERE l.book_id = b.id)
           OR (b.status = 'Checked Out' AND b.borrow_count = 0)
      `
    })().catch((error) => {
      schemaReady = null
      throw error
    })
  }
  return schemaReady
}
