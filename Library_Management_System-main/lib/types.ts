export interface Book {
  id: number
  title: string
  author: string
  genre: string
  year: number
  status: "Available" | "Checked Out"
  borrowed_date: string | null
  cover_image?: string | null
  due_return_date?: string | null
  is_overdue?: boolean
  is_extended?: boolean
  reservation_count?: number
  my_request_status?: "pending" | "approved" | "rejected" | null
  student_borrow_limit_reached?: boolean
  borrowed_by_student?: boolean
}

export interface BookRatingSummary {
  book_id: number
  average_rating: number | null
  rating_count: number
  my_rating: number | null
  can_rate: boolean
}

export interface Patron {
  id: number
  name: string
  books_checked_out: number[]
  has_login?: boolean
}

export interface BorrowRequest {
  id: number
  book_id: number
  book_title: string
  patron_id: number
  patron_name: string
  status: "pending" | "approved" | "rejected" | "cancelled"
  book_status: Book["status"]
  requested_at: string
  requested_days: number
  queue_position: number | null
}

export interface BookHighlights {
  recent_book: Pick<Book, "id" | "title" | "author" | "genre" | "year" | "cover_image"> | null
  most_borrowed_book: (Pick<Book, "id" | "title" | "author" | "genre" | "year" | "cover_image"> & { borrow_count: number }) | null
}

export interface LibraryStats extends BookHighlights {
  total_books: number
  available_books: number
  checked_out_books: number
  total_patrons: number
  active_patrons: number
}
