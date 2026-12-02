import type { Book, Patron, LibraryStats, BookHighlights, BorrowRequest, BookRatingSummary } from "./types"
import {
  DEFAULT_BORROW_REQUEST_DAYS,
  MAX_BORROWED_BOOKS_PER_PATRON,
  MAX_BORROW_REQUEST_DAYS,
} from "./constants"
import { ensureDatabaseSchema, sql } from "./database"

export interface StudentPasswordHash {
  salt: string
  passwordHash: string
  iterations: number
}

function getManilaDate(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date())
  const dateParts: Record<string, string> = {}
  for (const part of parts) {
    if (part.type !== "literal") dateParts[part.type] = part.value
  }
  const { year, month, day } = dateParts
  if (!year || !month || !day) throw new Error("Unable to determine the current date in Asia/Manila.")
  return `${year}-${month}-${day}`
}

function addDaysToDate(date: string, days: number): string {
  const result = new Date(`${date}T00:00:00.000Z`)
  result.setUTCDate(result.getUTCDate() + days)
  return result.toISOString().slice(0, 10)
}

export async function loadBooks(studentId?: number): Promise<Book[]> {
  await ensureDatabaseSchema()
  const rows = await sql`
    SELECT b.id, b.title, b.author, b.genre, b.year, b.status, b.borrowed_date, l.patron_id,
           CASE WHEN b.cover_image_key IS NULL THEN NULL ELSE '/api/books/' || b.id::text || '/cover?v=' || md5(b.cover_image_key) END AS cover_image,
           l.due_return_date::text AS due_return_date, l.extended_at,
           (SELECT COUNT(*)::int FROM borrow_requests br WHERE br.book_id = b.id AND br.status = 'pending') AS reservation_count,
           (SELECT br.status FROM borrow_requests br
            WHERE br.book_id = b.id AND br.patron_id = ${studentId ?? null}
            ORDER BY br.requested_at DESC, br.id DESC LIMIT 1) AS my_request_status,
           (SELECT COUNT(*)::int FROM loans WHERE patron_id = ${studentId ?? null}) AS student_borrowed_count
    FROM books b
    LEFT JOIN loans l ON l.book_id = b.id
    ORDER BY b.id
  `
  return rows.map((row) => {
    const dueReturnDate = row.due_return_date ? String(row.due_return_date).slice(0, 10) : null
    const isOverdue =
      row.status === "Checked Out" &&
      Boolean(dueReturnDate) &&
      dueReturnDate! < getManilaDate()
    return {
      id: row.id,
      title: row.title,
      author: row.author,
      genre: row.genre || "Uncategorized",
      year: row.year,
      status: row.status,
      borrowed_date: row.borrowed_date,
      cover_image: row.cover_image,
      due_return_date: dueReturnDate,
      is_overdue: isOverdue,
      is_extended: Boolean(row.extended_at),
      reservation_count: Number(row.reservation_count ?? 0),
      my_request_status: row.my_request_status ?? null,
      student_borrow_limit_reached:
        studentId !== undefined && Number(row.student_borrowed_count ?? 0) >= MAX_BORROWED_BOOKS_PER_PATRON,
      borrowed_by_student: studentId !== undefined && Number(row.patron_id) === studentId,
    }
  }) as Book[]
}

export async function getBookById(id: number): Promise<Book | undefined> {
  await ensureDatabaseSchema()
  const rows = await sql`
    SELECT b.id, b.title, b.author, b.genre, b.year, b.status, b.borrowed_date,
           CASE WHEN b.cover_image_key IS NULL THEN NULL ELSE '/api/books/' || b.id::text || '/cover?v=' || md5(b.cover_image_key) END AS cover_image,
           l.due_return_date::text AS due_return_date, l.extended_at
    FROM books b
    LEFT JOIN loans l ON l.book_id = b.id
    WHERE b.id = ${id}
  `
  const row = rows[0]
  if (!row) return undefined
  const dueReturnDate = row.due_return_date ? String(row.due_return_date).slice(0, 10) : null
  return {
    ...row,
    borrowed_date: row.borrowed_date,
    cover_image: row.cover_image,
    due_return_date: dueReturnDate,
    is_extended: Boolean(row.extended_at),
    is_overdue:
      row.status === "Checked Out" &&
      Boolean(dueReturnDate) &&
      dueReturnDate! < getManilaDate(),
  } as Book
}

export async function addBook(id: number, title: string, author: string, year: number, genre: string, coverImageKey?: string): Promise<{ success: boolean; message: string; book?: Book }> {
  await ensureDatabaseSchema()
  if (!Number.isInteger(id) || id < 1) {
    return { success: false, message: "Book ID must be a positive whole number." }
  }
  const existing = await sql`SELECT id FROM books WHERE id = ${id}`
  if (existing.length > 0) {
    return { success: false, message: `Book ID ${id} is already in use.` }
  }
  const [book] = await sql`
    INSERT INTO books (id, title, author, genre, year, status, borrowed_date, cover_image_key)
    VALUES (${id}, ${title}, ${author}, ${genre}, ${year}, 'Available', NULL, ${coverImageKey ?? null})
    RETURNING id, title, author, genre, year, status, borrowed_date
  `
  await sql`INSERT INTO transaction_history (transaction_type, book_id, book_title) VALUES ('arrival', ${id}, ${title})`
  return { success: true, message: `Book "${title}" added successfully with ID ${id}.`, book: book as Book }
}

export async function updateBook(id: number, updates: Partial<Pick<Book, "title" | "author" | "genre" | "year">> & { coverImageKey?: string }): Promise<{ success: boolean; message: string }> {
  await ensureDatabaseSchema()
  const existing = await sql`SELECT id FROM books WHERE id = ${id}`
  if (existing.length === 0) return { success: false, message: `Book with ID ${id} not found.` }
  await sql`
    UPDATE books
    SET title = COALESCE(${updates.title ?? null}, title),
        author = COALESCE(${updates.author ?? null}, author),
        genre = COALESCE(${updates.genre ?? null}, genre),
        year = COALESCE(${updates.year ?? null}, year),
        cover_image_key = COALESCE(${updates.coverImageKey ?? null}, cover_image_key)
    WHERE id = ${id}
  `
  return { success: true, message: `Book ID ${id} updated successfully.` }
}

export async function getBookCoverKey(id: number): Promise<string | null> {
  await ensureDatabaseSchema()
  const [book] = await sql`SELECT cover_image_key FROM books WHERE id = ${id}`
  return book?.cover_image_key ?? null
}

export async function deleteBook(id: number): Promise<{ success: boolean; message: string }> {
  await ensureDatabaseSchema()
  const [book] = await sql`
    SELECT b.title, b.status,
           (SELECT COUNT(*)::int FROM borrow_requests br WHERE br.book_id = b.id AND br.status = 'pending') AS pending_requests
    FROM books b
    WHERE b.id = ${id}
  `
  if (!book) return { success: false, message: `Book with ID ${id} not found.` }
  if (book.status === "Checked Out") return { success: false, message: `Cannot delete book "${book.title}" - it is currently checked out.` }
  if (book.pending_requests > 0) return { success: false, message: `Cannot delete book "${book.title}" - it has pending borrow requests.` }
  await sql`INSERT INTO transaction_history (transaction_type, book_id, book_title) VALUES ('removal', ${id}, ${book.title})`
  await sql`DELETE FROM loans WHERE book_id = ${id}`
  await sql`DELETE FROM books WHERE id = ${id}`
  return { success: true, message: `Book "${book.title}" deleted successfully.` }
}

export async function loadPatrons(): Promise<Patron[]> {
  await ensureDatabaseSchema()
  const rows = await sql`
    SELECT p.id, p.name,
           (p.password_hash IS NOT NULL) AS has_login,
           COALESCE(array_agg(l.book_id ORDER BY l.book_id) FILTER (WHERE l.book_id IS NOT NULL), ARRAY[]::integer[]) AS books_checked_out
    FROM patrons p
    LEFT JOIN loans l ON l.patron_id = p.id
    GROUP BY p.id, p.name
    ORDER BY p.id
  `
  return rows as Patron[]
}

export async function getPatronById(id: number): Promise<Patron | undefined> {
  const patrons = await loadPatrons()
  return patrons.find((patron) => patron.id === id)
}

export async function addPatron(id: number, name: string, password?: StudentPasswordHash): Promise<{ success: boolean; message: string; patron?: Patron }> {
  await ensureDatabaseSchema()
  if (!Number.isInteger(id) || id < 1) {
    return { success: false, message: "Patron ID must be a positive whole number." }
  }
  const existing = await sql`SELECT id FROM patrons WHERE id = ${id}`
  if (existing.length > 0) {
    return { success: false, message: `Patron ID ${id} is already in use.` }
  }
  await sql`
    INSERT INTO patrons (id, name, password_salt, password_hash, password_iterations)
    VALUES (${id}, ${name}, ${password?.salt ?? null}, ${password?.passwordHash ?? null}, ${password?.iterations ?? null})
  `
  await sql`
    INSERT INTO transaction_history (transaction_type, patron_id, patron_name)
    VALUES ('patron_add', ${id}, ${name})
  `
  return { success: true, message: `Patron "${name}" added successfully with ID ${id}.`, patron: { id, name, books_checked_out: [] } }
}

export async function updatePatron(id: number, name: string, password?: StudentPasswordHash): Promise<{ success: boolean; message: string }> {
  await ensureDatabaseSchema()
  const result = await sql`
    UPDATE patrons
    SET name = ${name},
        password_salt = COALESCE(${password?.salt ?? null}, password_salt),
        password_hash = COALESCE(${password?.passwordHash ?? null}, password_hash),
        password_iterations = COALESCE(${password?.iterations ?? null}, password_iterations)
    WHERE id = ${id}
    RETURNING id
  `
  if (result.length === 0) return { success: false, message: `Patron with ID ${id} not found.` }
  return { success: true, message: `Patron ID ${id} updated successfully.` }
}

export async function deletePatron(id: number): Promise<{ success: boolean; message: string }> {
  await ensureDatabaseSchema()
  const [patron] = await sql`
    SELECT p.name, COUNT(l.book_id)::int AS loan_count
    FROM patrons p
    LEFT JOIN loans l ON l.patron_id = p.id
    WHERE p.id = ${id}
    GROUP BY p.id, p.name
  `
  if (!patron) return { success: false, message: `Patron with ID ${id} not found.` }
  if (patron.loan_count > 0) return { success: false, message: `Cannot delete patron "${patron.name}" - they have ${patron.loan_count} book(s) checked out.` }
  await sql`DELETE FROM patrons WHERE id = ${id}`
  await sql`
    INSERT INTO transaction_history (transaction_type, patron_id, patron_name)
    VALUES ('patron_remove', ${id}, ${patron.name})
  `
  return { success: true, message: `Patron "${patron.name}" deleted successfully.` }
}

export async function borrowBook(bookId: number, patronId: number, durationDays = 14): Promise<{ success: boolean; message: string }> {
  await ensureDatabaseSchema()
  if (!Number.isInteger(durationDays) || durationDays < 1) {
    return { success: false, message: "Borrowing duration must be a positive whole number of days." }
  }

  const borrowedDate = new Date().toISOString().replace("T", " ").slice(0, 19)
  const dueDate = addDaysToDate(getManilaDate(), durationDays)
  const [patronRows, loanCountRows, bookRows, loan] = await sql.transaction((tx) => [
    tx`SELECT id, name FROM patrons WHERE id = ${patronId} FOR UPDATE`,
    tx`SELECT COUNT(*)::int AS loan_count FROM loans WHERE patron_id = ${patronId}`,
    tx`SELECT title, status FROM books WHERE id = ${bookId}`,
    tx`
      WITH updated_book AS (
        UPDATE books
        SET status = 'Checked Out',
            borrowed_date = ${borrowedDate},
            borrow_count = borrow_count + 1
        WHERE id = ${bookId}
          AND status = 'Available'
          AND EXISTS (SELECT 1 FROM patrons WHERE id = ${patronId})
          AND (SELECT COUNT(*) FROM loans WHERE patron_id = ${patronId}) < ${MAX_BORROWED_BOOKS_PER_PATRON}
        RETURNING id
      )
      INSERT INTO loans (patron_id, book_id, borrowed_date, due_return_date)
      SELECT ${patronId}, id, ${borrowedDate}, ${dueDate}
      FROM updated_book
      RETURNING book_id
    `,
  ])
  const patron = patronRows[0]
  if (!patron) return { success: false, message: `Patron with ID ${patronId} not found.` }
  if (loanCountRows[0].loan_count >= MAX_BORROWED_BOOKS_PER_PATRON) {
    return {
      success: false,
      message: `Patron "${patron.name}" has reached the ${MAX_BORROWED_BOOKS_PER_PATRON}-book checkout limit.`,
    }
  }
  const book = bookRows[0]
  if (!book) return { success: false, message: `Book with ID ${bookId} not found.` }
  if (book.status === "Checked Out") return { success: false, message: `Book "${book.title}" is currently checked out.` }
  if (loan.length === 0) return { success: false, message: `Book "${book.title}" is currently checked out.` }
  await sql`INSERT INTO transaction_history (transaction_type, book_id, book_title, patron_id, patron_name) VALUES ('borrow', ${bookId}, ${book.title}, ${patronId}, ${patron.name})`
  return { success: true, message: `Book "${book.title}" borrowed successfully by ${patron.name}.` }
}

export async function returnBook(bookId: number, patronId: number): Promise<{ success: boolean; message: string }> {
  await ensureDatabaseSchema()
  const [book] = await sql`SELECT title FROM books WHERE id = ${bookId}`
  if (!book) return { success: false, message: `Book with ID ${bookId} not found.` }
  const [patron] = await sql`SELECT name FROM patrons WHERE id = ${patronId}`
  if (!patron) return { success: false, message: `Patron with ID ${patronId} not found.` }
  const loan = await sql`SELECT 1 FROM loans WHERE patron_id = ${patronId} AND book_id = ${bookId}`
  if (loan.length === 0) return { success: false, message: `Patron "${patron.name}" does not have book "${book.title}" checked out.` }

  await sql`DELETE FROM loans WHERE patron_id = ${patronId} AND book_id = ${bookId}`
  await sql`UPDATE books SET status = 'Available', borrowed_date = NULL WHERE id = ${bookId}`
  await sql`INSERT INTO transaction_history (transaction_type, book_id, book_title, patron_id, patron_name) VALUES ('return', ${bookId}, ${book.title}, ${patronId}, ${patron.name})`
  return { success: true, message: `Book "${book.title}" returned successfully by ${patron.name}.` }
}

export async function extendBookLoan(bookId: number, extensionDays = 1): Promise<{ success: boolean; message: string }> {
  await ensureDatabaseSchema()
  if (!Number.isInteger(extensionDays) || extensionDays < 1 || extensionDays > 7) {
    return { success: false, message: "Extension duration must be a whole number between 1 and 7 days." }
  }

  const [book] = await sql`SELECT title FROM books WHERE id = ${bookId}`
  if (!book) return { success: false, message: `Book with ID ${bookId} not found.` }

  const [loan] = await sql`
    WITH extended_loan AS (
      UPDATE loans
      SET due_return_date = GREATEST(
            due_return_date,
            (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date
          ) + CAST(${extensionDays} AS INTEGER),
          extended_at = NOW()
      WHERE book_id = ${bookId}
      RETURNING patron_id, due_return_date::text AS due_return_date
    ), recorded_extension AS (
      INSERT INTO transaction_history (transaction_type, book_id, book_title, patron_id, patron_name, extension_days)
      SELECT 'extend', ${bookId}, ${book.title}, extended_loan.patron_id, patrons.name, ${extensionDays}
      FROM extended_loan
      JOIN patrons ON patrons.id = extended_loan.patron_id
    )
    SELECT patron_id, due_return_date FROM extended_loan
  `
  if (!loan) return { success: false, message: `Book "${book.title}" is not currently checked out.` }

  const dueDate = String(loan.due_return_date).slice(0, 10)
  return {
    success: true,
    message: `The due date for "${book.title}" was extended by ${extensionDays} days, through ${dueDate}.`,
  }
}

export async function createBorrowRequest(
  bookId: number,
  patronId: number,
  requestedDays = DEFAULT_BORROW_REQUEST_DAYS,
) {
  if (!Number.isSafeInteger(requestedDays) || requestedDays < 1 || requestedDays > MAX_BORROW_REQUEST_DAYS) {
    return { success: false, message: "Choose a borrowing period between 1 and 14 days." }
  }
  await ensureDatabaseSchema()
  const [request] = await sql`
    INSERT INTO borrow_requests (book_id, patron_id, status, requested_days)
    SELECT b.id, p.id, 'pending', ${requestedDays}
    FROM books b
    CROSS JOIN patrons p
    WHERE b.id = ${bookId}
      AND p.id = ${patronId}
      AND b.status = 'Available'
      AND (SELECT COUNT(*) FROM loans WHERE patron_id = p.id) < ${MAX_BORROWED_BOOKS_PER_PATRON}
      AND NOT EXISTS (
        SELECT 1 FROM borrow_requests br
        WHERE br.book_id = b.id AND br.patron_id = p.id AND br.status = 'pending'
      )
    ON CONFLICT (book_id, patron_id) WHERE status = 'pending' DO NOTHING
    RETURNING id
  `
  if (request) return { success: true, message: `Borrow request added to the queue for ${requestedDays} days.` }

  const [book] = await sql`SELECT title, status FROM books WHERE id = ${bookId}`
  if (!book) return { success: false, message: `Book with ID ${bookId} was not found.` }
  const [existing] = await sql`
    SELECT 1 FROM borrow_requests
    WHERE book_id = ${bookId} AND patron_id = ${patronId} AND status = 'pending'
  `
  if (existing) return { success: false, message: "You already have a pending request for this book." }
  const [loanCount] = await sql`SELECT COUNT(*)::int AS count FROM loans WHERE patron_id = ${patronId}`
  if (Number(loanCount.count) >= MAX_BORROWED_BOOKS_PER_PATRON) {
    return {
      success: false,
      message: `You have reached the ${MAX_BORROWED_BOOKS_PER_PATRON}-book limit. Return a book before requesting another.`,
    }
  }
  if (book.status !== "Available") return { success: false, message: "This book is not currently available to request." }
  return { success: false, message: "Unable to submit the borrow request." }
}

export async function loadBookRatings(patronId?: number): Promise<BookRatingSummary[]> {
  await ensureDatabaseSchema()
  const rows = await sql`
    SELECT b.id AS book_id,
           AVG(r.rating)::float AS average_rating,
           COUNT(r.rating)::int AS rating_count,
           (SELECT own.rating FROM book_ratings own
            WHERE own.book_id = b.id AND own.patron_id = ${patronId ?? null}) AS my_rating,
           CASE WHEN ${patronId ?? null}::integer IS NULL THEN false ELSE EXISTS (
             SELECT 1 FROM transaction_history th
             WHERE th.book_id = b.id AND th.patron_id = ${patronId ?? null} AND th.transaction_type = 'borrow'
           ) END AS can_rate
    FROM books b
    LEFT JOIN book_ratings r ON r.book_id = b.id
    GROUP BY b.id
    ORDER BY b.id
  `
  return rows.map((row) => ({
    book_id: Number(row.book_id),
    average_rating: row.average_rating === null ? null : Number(row.average_rating),
    rating_count: Number(row.rating_count),
    my_rating: row.my_rating === null ? null : Number(row.my_rating),
    can_rate: Boolean(row.can_rate),
  }))
}

export async function saveBookRating(bookId: number, patronId: number, rating: number) {
  await ensureDatabaseSchema()
  const [saved] = await sql`
    INSERT INTO book_ratings (book_id, patron_id, rating)
    SELECT b.id, p.id, ${rating}
    FROM books b
    CROSS JOIN patrons p
    WHERE b.id = ${bookId}
      AND p.id = ${patronId}
      AND EXISTS (
        SELECT 1 FROM transaction_history th
        WHERE th.book_id = b.id AND th.patron_id = p.id AND th.transaction_type = 'borrow'
      )
    ON CONFLICT (book_id, patron_id)
    DO UPDATE SET rating = EXCLUDED.rating, updated_at = NOW()
    RETURNING rating
  `
  if (saved) return { success: true, message: "Your rating has been saved." }

  const [book] = await sql`SELECT id FROM books WHERE id = ${bookId}`
  if (!book) return { success: false, message: "Book not found." }

  return { success: false, message: "You can rate a book only after you have borrowed it." }
}

export async function loadBorrowRequests(patronId?: number): Promise<BorrowRequest[]> {
  await ensureDatabaseSchema()
  const rows = await sql`
    WITH requests AS (
      SELECT br.id, br.book_id, b.title AS book_title, b.status AS book_status,
             br.patron_id, p.name AS patron_name, br.status, br.requested_at, br.requested_days,
             CASE WHEN br.status = 'pending' THEN
               ROW_NUMBER() OVER (PARTITION BY br.book_id, br.status ORDER BY br.requested_at, br.id)::int
             ELSE NULL END AS queue_position
      FROM borrow_requests br
      JOIN books b ON b.id = br.book_id
      JOIN patrons p ON p.id = br.patron_id
    )
    SELECT * FROM requests
    WHERE ${patronId ?? null}::integer IS NULL OR patron_id = ${patronId ?? null}
    ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, requested_at, id
  `
  return rows.map((row) => ({
    id: Number(row.id),
    book_id: Number(row.book_id),
    book_title: String(row.book_title),
    patron_id: Number(row.patron_id),
    patron_name: String(row.patron_name),
    status: row.status,
    book_status: row.book_status,
    requested_at: String(row.requested_at),
    requested_days: Number(row.requested_days),
    queue_position: row.queue_position === null ? null : Number(row.queue_position),
  })) as BorrowRequest[]
}

export async function cancelBorrowRequest(requestId: number, patronId: number) {
  await ensureDatabaseSchema()
  const [cancelled] = await sql`
    WITH cancelled_request AS (
      UPDATE borrow_requests
      SET status = 'cancelled', processed_at = NOW()
      WHERE id = ${requestId} AND patron_id = ${patronId} AND status = 'pending'
      RETURNING book_id
    )
    SELECT b.title AS book_title
    FROM cancelled_request cr
    JOIN books b ON b.id = cr.book_id
  `
  return cancelled
    ? { success: true, message: `Your request for "${cancelled.book_title}" was cancelled.` }
    : { success: false, message: "This pending request could not be found." }
}

export async function processBorrowRequest(requestId: number, action: "approve" | "reject") {
  await ensureDatabaseSchema()
  const [request] = await sql`
    SELECT br.id, br.book_id, br.patron_id, br.requested_at, br.requested_days, br.status,
           b.title AS book_title, b.status AS book_status, p.name AS patron_name
    FROM borrow_requests br
    JOIN books b ON b.id = br.book_id
    JOIN patrons p ON p.id = br.patron_id
    WHERE br.id = ${requestId}
  `
  if (!request || request.status !== "pending") {
    return { success: false, message: "This request is no longer pending." }
  }
  if (action === "reject") {
    const [updated] = await sql`
      UPDATE borrow_requests
      SET status = 'rejected', processed_at = NOW()
      WHERE id = ${requestId} AND status = 'pending'
      RETURNING id
    `
    return updated
      ? { success: true, message: `Borrow request for "${request.book_title}" was rejected.` }
      : { success: false, message: "This request is no longer pending." }
  }

  const [earlierRequest] = await sql`
    SELECT id FROM borrow_requests
    WHERE book_id = ${request.book_id} AND status = 'pending'
      AND (requested_at, id) < (${request.requested_at}, ${request.id})
  `
  if (earlierRequest) return { success: false, message: "Approve or reject earlier requests for this book first." }
  if (request.book_status !== "Available") return { success: false, message: "This book is not currently available." }

  const borrowedDate = new Date().toISOString().replace("T", " ").slice(0, 19)
  const dueDate = addDaysToDate(getManilaDate(), Number(request.requested_days))
  const [approved] = await sql`
    WITH pending_request AS MATERIALIZED (
      SELECT br.id, br.book_id, br.patron_id, p.name AS patron_name, b.title AS book_title
      FROM borrow_requests br
      JOIN patrons p ON p.id = br.patron_id
      JOIN books b ON b.id = br.book_id
      WHERE br.id = ${requestId}
        AND br.status = 'pending'
        AND b.status = 'Available'
        AND NOT EXISTS (
          SELECT 1 FROM borrow_requests prior
          WHERE prior.book_id = br.book_id AND prior.status = 'pending'
            AND (prior.requested_at, prior.id) < (br.requested_at, br.id)
        )
        AND (SELECT COUNT(*) FROM loans WHERE patron_id = br.patron_id) < ${MAX_BORROWED_BOOKS_PER_PATRON}
      FOR UPDATE OF br, b
    ), checked_out AS (
      UPDATE books
      SET status = 'Checked Out', borrowed_date = ${borrowedDate}, borrow_count = borrow_count + 1
      WHERE id = (SELECT book_id FROM pending_request) AND status = 'Available'
      RETURNING id
    ), new_loan AS (
      INSERT INTO loans (patron_id, book_id, borrowed_date, due_return_date)
      SELECT pr.patron_id, co.id, ${borrowedDate}, ${dueDate}
      FROM pending_request pr JOIN checked_out co ON co.id = pr.book_id
      RETURNING patron_id, book_id
    ), approved_request AS (
      UPDATE borrow_requests br
      SET status = 'approved', processed_at = NOW()
      FROM new_loan loan
      WHERE br.id = ${requestId} AND br.book_id = loan.book_id AND br.patron_id = loan.patron_id
      RETURNING br.id, br.book_id, br.patron_id
    ), recorded AS (
      INSERT INTO transaction_history (transaction_type, book_id, book_title, patron_id, patron_name)
      SELECT 'borrow', ar.book_id, ${request.book_title}, ar.patron_id, ${request.patron_name}
      FROM approved_request ar
      RETURNING id
    )
    SELECT id FROM approved_request
  `
  if (approved) return { success: true, message: `Request approved; "${request.book_title}" was checked out to ${request.patron_name}.` }

  const [loanCount] = await sql`SELECT COUNT(*)::int AS count FROM loans WHERE patron_id = ${request.patron_id}`
  if (loanCount.count >= MAX_BORROWED_BOOKS_PER_PATRON) {
    return { success: false, message: `${request.patron_name} has reached the ${MAX_BORROWED_BOOKS_PER_PATRON}-book checkout limit.` }
  }
  return { success: false, message: "The book is no longer available or the queue changed. Refresh and try again." }
}

export async function getBookHighlights(): Promise<BookHighlights> {
  await ensureDatabaseSchema()
  const [[recentBook], [mostBorrowedBook]] = await Promise.all([
    sql`
      SELECT id, title, author, genre, year,
             CASE WHEN cover_image_key IS NULL THEN NULL ELSE '/api/books/' || id::text || '/cover?v=' || md5(cover_image_key) END AS cover_image
      FROM books
      ORDER BY created_at DESC, id DESC
      LIMIT 1
    `,
    sql`
      SELECT id, title, author, genre, year, borrow_count,
             CASE WHEN cover_image_key IS NULL THEN NULL ELSE '/api/books/' || id::text || '/cover?v=' || md5(cover_image_key) END AS cover_image
      FROM books
      WHERE borrow_count > 0
      ORDER BY borrow_count DESC, id ASC
      LIMIT 1
    `,
  ])
  return {
    recent_book: recentBook
      ? {
          id: recentBook.id,
          title: recentBook.title,
          author: recentBook.author,
          genre: recentBook.genre,
          year: recentBook.year,
          cover_image: recentBook.cover_image,
        }
      : null,
    most_borrowed_book: mostBorrowedBook
      ? {
          id: mostBorrowedBook.id,
          title: mostBorrowedBook.title,
          author: mostBorrowedBook.author,
          genre: mostBorrowedBook.genre,
          year: mostBorrowedBook.year,
          cover_image: mostBorrowedBook.cover_image,
          borrow_count: mostBorrowedBook.borrow_count,
        }
      : null,
  }
}

export async function getStatistics(): Promise<LibraryStats> {
  await ensureDatabaseSchema()
  const [[stats], highlights] = await Promise.all([
    sql`
      SELECT
        (SELECT COUNT(*)::int FROM books) AS total_books,
        (SELECT COUNT(*)::int FROM books WHERE status = 'Available') AS available_books,
        (SELECT COUNT(*)::int FROM patrons) AS total_patrons,
        (SELECT COUNT(DISTINCT patron_id)::int FROM loans) AS active_patrons
    `,
    getBookHighlights(),
  ])
  return {
    total_books: stats.total_books,
    available_books: stats.available_books,
    checked_out_books: stats.total_books - stats.available_books,
    total_patrons: stats.total_patrons,
    active_patrons: stats.active_patrons,
    ...highlights,
  }
}

export async function exportBooksToCSV(): Promise<string> {
  const books = await loadBooks()
  const headers = ["ID", "Title", "Author", "Genre", "Year", "Status", "Borrowed Date", "Due Return Date"]
  const rows = books.map((book) => [
    book.id,
    `"${book.title}"`,
    `"${book.author}"`,
    `"${book.genre}"`,
    book.year,
    book.is_overdue ? "Overdue" : book.status,
    book.borrowed_date || "N/A",
    book.due_return_date || "N/A",
  ])
  return [headers.join(","), ...rows.map((row) => row.join(","))].join("\n")
}

export async function exportPatronsToCSV(): Promise<string> {
  const patrons = await loadPatrons()
  const headers = ["ID", "Name", "Books Checked Out"]
  const rows = patrons.map((patron) => [patron.id, `"${patron.name}"`, patron.books_checked_out.length])
  return [headers.join(","), ...rows.map((row) => row.join(","))].join("\n")
}


export interface TransactionHistoryEntry {
  id: number
  transaction_type: "arrival" | "removal" | "borrow" | "return" | "extend" | "patron_add" | "patron_remove"
  book_id: number | null
  book_title: string | null
  patron_id: number | null
  patron_name: string | null
  extension_days: number | null
  quantity: number
  occurred_at: string
}

export async function loadTransactionHistory(patronId?: number): Promise<TransactionHistoryEntry[]> {
  await ensureDatabaseSchema()
  const rows = await sql`
    SELECT id, transaction_type, book_id, book_title, patron_id, patron_name, extension_days, quantity, occurred_at
    FROM transaction_history
    WHERE ${patronId ?? null}::integer IS NULL
       OR (patron_id = ${patronId ?? null} AND transaction_type IN ('borrow', 'return', 'extend'))
    ORDER BY occurred_at DESC, id DESC
  `
  return rows as TransactionHistoryEntry[]
}
