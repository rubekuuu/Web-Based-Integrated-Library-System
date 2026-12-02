"use client"

import { useState, useCallback, type FormEvent } from "react"
import useSWR, { mutate } from "swr"
import type { Book, Patron, LibraryStats, BookHighlights, BookRatingSummary } from "@/lib/types"
import { Button } from "@/components/ui/button"
import { useToast } from "@/hooks/use-toast"
import { Toaster } from "@/components/ui/toaster"
import { BookTable } from "./book-table"
import { PatronTable } from "./patron-table"
import { BookForm, type BookFormValues } from "./book-form"
import { BookCover } from "./book-cover"
import { PatronForm } from "./patron-form"
import { TransactionPanel } from "./transaction-panel"
import { TransactionHistory } from "./transaction-history"
import { StatsCards } from "./stats-cards"
import { ConfirmDialog } from "./confirm-dialog"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { BrandFooter } from "./brand-footer"
import { LibraryNavigation } from "./library-navigation"
import { BorrowQueue } from "./borrow-queue"
import { BookOpen, Download, Plus, Send, Star, TrendingUp } from "lucide-react"
import Image from "next/image"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { OrcaLoader } from "@/components/ui/orca-loader"

export type LibraryPage = "home" | "books" | "patrons" | "transactions" | "queue" | "history"

const fetcher = async (url: string) => {
  const response = await fetch(url)
  const data = await response.json()
  if (!response.ok) {
    throw new Error(data?.message || "Unable to load library data.")
  }
  return data
}

async function readApiResponse(response: Response) {
  const text = await response.text()
  if (!text) {
    return { success: false, message: `The server returned no response (${response.status}).` }
  }
  try {
    return JSON.parse(text)
  } catch {
    return { success: false, message: `The server returned an invalid response (${response.status}).` }
  }
}

function toBookFormData(data: BookFormValues) {
  const formData = new FormData()
  formData.append("id", String(data.id))
  formData.append("title", data.title)
  formData.append("author", data.author)
  formData.append("genre", data.genre)
  formData.append("year", String(data.year))
  if (data.coverImage) formData.append("coverImage", data.coverImage)
  return formData
}

function formatStudentLoanDate(value: string | null) {
  if (!value) return "—"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeZone: "Asia/Manila",
  }).format(date)
}

function StudentBorrowedBooks({ books, isLoading }: { books: Book[]; isLoading: boolean }) {
  const borrowedBooks = books.filter((book) => book.borrowed_by_student)

  return (
    <Card className="mt-6 border-emerald-100 shadow-sm dark:border-slate-800">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="flex items-center gap-2 text-lg">
          <BookOpen className="h-5 w-5 text-emerald-700 dark:text-emerald-300" />
          Currently Borrowed
        </CardTitle>
        {!isLoading && <span className="text-sm text-muted-foreground">{borrowedBooks.length} book{borrowedBooks.length === 1 ? "" : "s"}</span>}
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <p className="py-4 text-center text-sm text-muted-foreground">Loading your borrowed books...</p>
        ) : borrowedBooks.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">You do not have any books checked out.</p>
        ) : (
          <ul className="space-y-3">
            {borrowedBooks.map((book) => (
              <li key={book.id} className="flex flex-wrap items-center gap-4 rounded-lg border border-emerald-100 p-3 dark:border-slate-800">
                <BookCover
                  bookId={book.id}
                  src={book.cover_image}
                  title={book.title}
                  author={book.author}
                  year={book.year}
                  genre={book.genre}
                  className="h-16 w-12 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-slate-900 dark:text-slate-100">{book.title}</p>
                  <p className="truncate text-sm text-muted-foreground">{book.author}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Borrowed {formatStudentLoanDate(book.borrowed_date)} · Due {formatStudentLoanDate(book.due_return_date ?? null)}
                  </p>
                </div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                  book.is_overdue
                    ? "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200"
                    : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                }`}>
                  {book.is_overdue ? "Overdue" : "Checked out"}
                </span>
                {book.is_extended && (
                  <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-700 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-300">
                    + Extended
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

export function LibraryDashboard({
  page,
  role = "admin",
}: {
  page: LibraryPage
  role?: "admin" | "student"
}) {
  const { toast } = useToast()
  
  // Fetch data
  const { data: booksData, isLoading: booksLoading } = useSWR<Book[]>(page === "history" ? null : "/api/books", fetcher, {
    refreshInterval: role === "student" ? 15000 : 0,
  })
  const { data: patronsData, isLoading: patronsLoading } = useSWR<Patron[]>(
    role === "admin" ? "/api/patrons" : null,
    fetcher,
  )
  const books = Array.isArray(booksData) ? booksData : []
  const patrons = Array.isArray(patronsData) ? patronsData : []
  const { data: stats, isLoading: statsLoading } = useSWR<LibraryStats>(
    role === "admin" && page === "home" ? "/api/stats" : null,
    fetcher,
  )
  const { data: studentHighlights, isLoading: highlightsLoading } = useSWR<BookHighlights>(
    role === "student" && page === "home" ? "/api/stats" : null,
    fetcher,
  )
  const { data: bookRatings, isLoading: ratingsLoading } = useSWR<BookRatingSummary[]>(
    page === "home" ? "/api/ratings" : null,
    fetcher,
    { refreshInterval: 15000 },
  )
  const bookHighlights = role === "admin" ? stats : studentHighlights
  const overviewLoading = role === "admin" ? statsLoading : highlightsLoading
  const ratingsByBookId = new Map((bookRatings ?? []).map((rating) => [rating.book_id, rating]))
  const ratedBooks = books.flatMap((book) => {
    const rating = ratingsByBookId.get(book.id)
    return rating && rating.rating_count > 0
      ? [{ book, rating }]
      : []
  })
  const mostLikedBook = [...ratedBooks].sort(
    (first, second) =>
      (second.rating.average_rating ?? 0) - (first.rating.average_rating ?? 0) ||
      second.rating.rating_count - first.rating.rating_count,
  )[0]
  const mostRatedBook = [...ratedBooks].sort(
    (first, second) =>
      second.rating.rating_count - first.rating.rating_count ||
      (second.rating.average_rating ?? 0) - (first.rating.average_rating ?? 0),
  )[0]
  
  // Form states
  const [bookFormOpen, setBookFormOpen] = useState(false)
  const [patronFormOpen, setPatronFormOpen] = useState(false)
  const [editingBook, setEditingBook] = useState<Book | null>(null)
  const [editingPatron, setEditingPatron] = useState<Patron | null>(null)
  const [requestingBook, setRequestingBook] = useState<Book | null>(null)
  const [requestedDays, setRequestedDays] = useState("14")
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false)
  
  // Confirm dialog states
  const [deleteBookConfirm, setDeleteBookConfirm] = useState<Book | null>(null)
  const [deletePatronConfirm, setDeletePatronConfirm] = useState<Patron | null>(null)

  // Refresh all data
  const refreshData = useCallback(() => {
    mutate("/api/books")
    mutate("/api/patrons")
    mutate("/api/stats")
    mutate("/api/transactions/history")
    mutate("/api/borrow-requests")
  }, [])

  // Book operations
  const handleAddBook = async (data: BookFormValues) => {
    const res = await fetch("/api/books", {
      method: "POST",
      body: toBookFormData(data),
    })
    const result = await readApiResponse(res)
    const isDuplicate = !result.success && res.status === 409
    toast({
      title: result.success ? "Success" : isDuplicate ? "Oops! Book already exists" : "Error",
      description: result.message,
      variant: result.success ? "default" : "destructive",
      className: isDuplicate
        ? "border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100" : undefined,
    })
    if (result.success) refreshData()
    return result.success
  }

  const handleUpdateBook = async (data: BookFormValues) => {
    const res = await fetch("/api/books", {
      method: "PUT",
      body: toBookFormData(data),
    })
    const result = await readApiResponse(res)
    toast({
      title: result.success ? "Success" : "Error",
      description: result.message,
      variant: result.success ? "default" : "destructive",
    })
    if (result.success) refreshData()
    return result.success
  }

  const handleDeleteBook = async (book: Book) => {
    const res = await fetch(`/api/books?id=${book.id}`, { method: "DELETE" })
    const result = await readApiResponse(res)
    toast({
      title: result.success ? "Success" : "Error",
      description: result.message,
      variant: result.success ? "default" : "destructive",
    })
    if (result.success) refreshData()
    setDeleteBookConfirm(null)
  }

  const handleExtendBook = async (bookId: number, extensionDays: number) => {
    const res = await fetch("/api/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "extend", bookId, extensionDays }),
    })
    const result = await readApiResponse(res)
    const isInvalidDuration = !result.success && res.status === 400 && result.message.includes("Extension duration")  
    toast({
      title: result.success ? "Success" : "Invalid Extension Duration",
      description: result.message,
      variant: result.success ? "default" : "destructive",
      className: isInvalidDuration ? "border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100" : undefined,
    })
    if (result.success) refreshData()
    return result.success
  }

  // Patron operations
  const handleAddPatron = async (data: { id: number; name: string; password?: string }) => {
    const res = await fetch("/api/patrons", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    })
    const result = await readApiResponse(res)
    const isDuplicate = !result.success && res.status === 409
    toast({
      title: result.success ? "Success" : isDuplicate ? "Oops! Patron already exists" : "Error",
      description: result.message,
      variant: result.success ? "default" : "destructive",
      className: isDuplicate
        ? "border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100" : undefined,
    })
    if (result.success) refreshData()
    return result.success
  }

  const handleUpdatePatron = async (data: { id: number; name: string; password?: string }) => {
    const res = await fetch("/api/patrons", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    })
    const result = await readApiResponse(res)
    toast({
      title: result.success ? "Success" : "Error",
      description: result.message,
      variant: result.success ? "default" : "destructive",
    })
    if (result.success) refreshData()
    return result.success
  }

  const handleDeletePatron = async (patron: Patron) => {
    const res = await fetch(`/api/patrons?id=${patron.id}`, { method: "DELETE" })
    const result = await readApiResponse(res)
    toast({
      title: result.success ? "Success" : "Error",
      description: result.message,
      variant: result.success ? "default" : "destructive",
    })
    if (result.success) refreshData()
    setDeletePatronConfirm(null)
  }

  // Transaction operations
  const handleBorrow = async (bookId: number, patronId: number, durationDays: number) => {
    const res = await fetch("/api/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "borrow", bookId, patronId, durationDays }),
    })
    const result = await readApiResponse(res)
    toast({
      title: result.success ? "Success" : "Error",
      description: result.message,
      variant: result.success ? "default" : "destructive",
    })
    if (result.success) refreshData()
    return result.success
  }

  const handleReturn = async (bookId: number, patronId: number) => {
    const res = await fetch("/api/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "return", bookId, patronId }),
    })
    const result = await readApiResponse(res)
    toast({
      title: result.success ? "Success" : "Error",
      description: result.message,
      variant: result.success ? "default" : "destructive",
    })
    if (result.success) refreshData()
    return result.success
  }

  // Export functions
  const handleExport = (type: "books" | "patrons") => {
    window.open(`/api/export?type=${type}`, "_blank")
  }

  const handleRequestBorrow = (book: Book) => {
    setRequestedDays("14")
    setRequestingBook(book)
  }

  const handleSubmitBorrowRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!requestingBook) return
    const days = Number(requestedDays)
    if (!Number.isSafeInteger(days) || days < 1 || days > 14) {
      toast({ title: "Invalid borrowing period", description: "Choose between 1 and 14 days.", variant: "destructive" })
      return
    }

    setIsSubmittingRequest(true)
    let response: Response
    let result: Awaited<ReturnType<typeof readApiResponse>>
    try {
      response = await fetch("/api/borrow-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookId: requestingBook.id, requestedDays: days }),
      })
      result = await readApiResponse(response)
    } catch {
      toast({ title: "Unable to submit request", description: "Please check your connection and try again.", variant: "destructive" })
      setIsSubmittingRequest(false)
      return
    }
    toast({
      title: result.success ? "Request submitted" : "Unable to submit request",
      description: result.message,
      variant: result.success ? "default" : "destructive",
    })
    if (result.success) {
      setRequestingBook(null)
      mutate("/api/books")
      mutate("/api/borrow-requests")
    }
    setIsSubmittingRequest(false)
  }

  // Edit handlers
  const openEditBook = (book: Book) => {
    setEditingBook(book)
    setBookFormOpen(true)
  }

  const openEditPatron = (patron: Patron) => {
    setEditingPatron(patron)
    setPatronFormOpen(true)
  }

  const closeBookForm = () => {
    setBookFormOpen(false)
    setEditingBook(null)
  }

  const closePatronForm = () => {
    setPatronFormOpen(false)
    setEditingPatron(null)
  }

  const isLoading = booksLoading || patronsLoading

  return (
    <div className="flex min-h-screen flex-col bg-slate-50/40 pb-16 dark:bg-slate-950 md:pb-0">
      <header className="sticky top-0 z-40 border-b border-emerald-100 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
        <div className="container mx-auto px-4">
          <div className="flex min-h-20 items-center justify-between gap-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-50 p-1 ring-1 ring-emerald-100 dark:bg-emerald-950 dark:ring-emerald-900">
                <Image src="/ORCA-green.png" alt="ORCA logo" width={44} height={44} className="h-10 w-10 object-contain" priority />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-sm font-bold tracking-tight sm:text-lg">
                  ORCA
                </h1>
                <p className="hidden text-xs text-slate-500 dark:text-slate-400 sm:block">
                  Organized Resource &amp; Catalog System
                </p>
              </div>
            </div>
            <LibraryNavigation role={role} />
          </div>
        </div>
      </header>

      <main className="container mx-auto w-full flex-1 px-4 py-6 sm:py-8">
        {page === "home" && (
          <section>
            <div className="mb-6">
              <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300">{role === "admin" ? "Dashboard" : "Student portal"}</p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
                {role === "admin" ? "Library overview" : "Discover books"}
              </h2>
            </div>
            {isLoading || overviewLoading ? (
              <div className="space-y-4">
                {role === "admin" && (
                  <div className="flex min-h-32 items-center justify-center">
                    <OrcaLoader />
                  </div>
                )}
                <div className={`grid gap-4 sm:grid-cols-2 ${role === "admin" ? "lg:grid-cols-4" : ""}`} aria-hidden="true">
                  {(role === "admin" ? [0, 1, 2, 3] : [0, 1]).map((item) => (
                    <div key={item} className="h-32 animate-pulse rounded-xl border border-emerald-100 bg-emerald-50/40 dark:border-slate-800 dark:bg-slate-900" />
                  ))}
                </div>
              </div>
            ) : role === "admin" && stats ? (
              <StatsCards stats={stats} />
            ) : null}
            {bookHighlights && (
              <div className="mt-6 grid gap-4 lg:grid-cols-2">
                <Card className="border-emerald-100 shadow-sm dark:border-slate-800">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                    <CardTitle className="text-sm font-medium">Most Recently Added</CardTitle>
                    <span className="rounded-lg bg-emerald-50 p-2 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                      <BookOpen className="h-4 w-4" />
                    </span>
                  </CardHeader>
                  <CardContent>
                    {bookHighlights.recent_book ? (
                      <div className="flex items-center gap-4">
                        <BookCover
                          bookId={bookHighlights.recent_book.id}
                          src={bookHighlights.recent_book.cover_image}
                          title={bookHighlights.recent_book.title}
                          author={bookHighlights.recent_book.author}
                          year={bookHighlights.recent_book.year}
                          genre={bookHighlights.recent_book.genre}
                          className="h-28 w-20"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-lg font-semibold text-slate-900 dark:text-slate-100">{bookHighlights.recent_book.title}</p>
                          <p className="mt-1 truncate text-sm text-muted-foreground">{bookHighlights.recent_book.author}</p>
                          <p className="mt-3 text-xs text-emerald-700 dark:text-emerald-300">
                            {bookHighlights.recent_book.genre} · {bookHighlights.recent_book.year} · ID {bookHighlights.recent_book.id}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="py-2 text-sm text-muted-foreground">No books have been added yet.</p>
                    )}
                  </CardContent>
                </Card>

                <Card className="border-emerald-100 shadow-sm dark:border-slate-800">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                    <CardTitle className="text-sm font-medium">Most Borrowed Book</CardTitle>
                    <span className="rounded-lg bg-emerald-50 p-2 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                      <TrendingUp className="h-4 w-4" />
                    </span>
                  </CardHeader>
                  <CardContent>
                    {bookHighlights.most_borrowed_book ? (
                      <div className="flex items-center gap-4">
                        <BookCover
                          bookId={bookHighlights.most_borrowed_book.id}
                          src={bookHighlights.most_borrowed_book.cover_image}
                          title={bookHighlights.most_borrowed_book.title}
                          author={bookHighlights.most_borrowed_book.author}
                          year={bookHighlights.most_borrowed_book.year}
                          genre={bookHighlights.most_borrowed_book.genre}
                          className="h-28 w-20"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-lg font-semibold text-slate-900 dark:text-slate-100">{bookHighlights.most_borrowed_book.title}</p>
                          <p className="mt-1 truncate text-sm text-muted-foreground">{bookHighlights.most_borrowed_book.author}</p>
                          <p className="mt-3 text-xs text-emerald-700 dark:text-emerald-300">
                            {bookHighlights.most_borrowed_book.borrow_count} checkout{bookHighlights.most_borrowed_book.borrow_count === 1 ? "" : "s"} recorded · ID {bookHighlights.most_borrowed_book.id}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="py-2 text-sm text-muted-foreground">No book checkouts have been recorded yet.</p>
                    )}
                  </CardContent>
                </Card>
              </div>
            )}
            <div className="mt-6 grid gap-4 lg:grid-cols-2">
              <Card className="border-emerald-100 shadow-sm dark:border-slate-800">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                  <CardTitle className="text-sm font-medium">Most Liked Book</CardTitle>
                  <span className="rounded-lg bg-amber-50 p-2 text-amber-600 dark:bg-amber-950 dark:text-amber-300">
                    <Star className="h-4 w-4 fill-current" />
                  </span>
                </CardHeader>
                <CardContent>
                  {ratingsLoading ? (
                    <p className="py-2 text-sm text-muted-foreground">Loading ratings...</p>
                  ) : mostLikedBook ? (
                    <div className="flex items-center gap-4">
                      <BookCover
                        bookId={mostLikedBook.book.id}
                        src={mostLikedBook.book.cover_image}
                        title={mostLikedBook.book.title}
                        author={mostLikedBook.book.author}
                        year={mostLikedBook.book.year}
                        genre={mostLikedBook.book.genre}
                        className="h-28 w-20"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-lg font-semibold text-slate-900 dark:text-slate-100">{mostLikedBook.book.title}</p>
                        <p className="mt-1 truncate text-sm text-muted-foreground">{mostLikedBook.book.author}</p>
                        <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">
                          {(mostLikedBook.rating.average_rating ?? 0).toFixed(1)} / 5 average · {mostLikedBook.rating.rating_count} rating{mostLikedBook.rating.rating_count === 1 ? "" : "s"}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="py-2 text-sm text-muted-foreground">No student ratings yet.</p>
                  )}
                </CardContent>
              </Card>
              <Card className="border-emerald-100 shadow-sm dark:border-slate-800">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                  <CardTitle className="text-sm font-medium">Most Rated Book</CardTitle>
                  <span className="rounded-lg bg-emerald-50 p-2 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                    <TrendingUp className="h-4 w-4" />
                  </span>
                </CardHeader>
                <CardContent>
                  {ratingsLoading ? (
                    <p className="py-2 text-sm text-muted-foreground">Loading ratings...</p>
                  ) : mostRatedBook ? (
                    <div className="flex items-center gap-4">
                      <BookCover
                        bookId={mostRatedBook.book.id}
                        src={mostRatedBook.book.cover_image}
                        title={mostRatedBook.book.title}
                        author={mostRatedBook.book.author}
                        year={mostRatedBook.book.year}
                        genre={mostRatedBook.book.genre}
                        className="h-28 w-20"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-lg font-semibold text-slate-900 dark:text-slate-100">{mostRatedBook.book.title}</p>
                        <p className="mt-1 truncate text-sm text-muted-foreground">{mostRatedBook.book.author}</p>
                        <p className="mt-3 text-xs text-emerald-700 dark:text-emerald-300">
                          {mostRatedBook.rating.rating_count} rating{mostRatedBook.rating.rating_count === 1 ? "" : "s"} · {(mostRatedBook.rating.average_rating ?? 0).toFixed(1)} / 5 average
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="py-2 text-sm text-muted-foreground">No student ratings yet.</p>
                  )}
                </CardContent>
              </Card>
            </div>
            {role === "student" && (
              <StudentBorrowedBooks books={books} isLoading={booksLoading} />
            )}
          </section>
        )}

        {page === "books" && (
          <section>
            <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300">{role === "admin" ? "Collection" : "Library catalog"}</p>
                <h2 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">{role === "admin" ? "Books" : "Browse books"}</h2>
              </div>
              {role === "admin" ? (
                <div className="flex gap-2">
                  <Button variant="outline" className="flex-1 border-emerald-200 dark:border-slate-700 sm:flex-none" onClick={() => handleExport("books")}>
                    <Download className="mr-2 h-4 w-4" />
                    Export CSV
                  </Button>
                  <Button className="flex-1 bg-emerald-600 text-white hover:bg-emerald-700 sm:flex-none" onClick={() => { setEditingBook(null); setBookFormOpen(true); }}>
                    <Plus className="mr-2 h-4 w-4" />
                    Add Book
                  </Button>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground"><Send className="mr-1 inline h-4 w-4" />Request an available book</p>
              )}
            </div>
            {isLoading ? (
              <div
                className="flex h-64 items-center justify-center rounded-xl border border-emerald-100 bg-white dark:border-slate-800 dark:bg-slate-900"
              >
                <OrcaLoader label="Loading books" />
              </div>
            ) : (
              <BookTable
                books={books}
                role={role}
                onEdit={openEditBook}
                onDelete={(book) => setDeleteBookConfirm(book)}
                onRequestBorrow={handleRequestBorrow}
              />
            )}
          </section>
        )}

        {page === "patrons" && (
          <section>
            <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300">Members</p>
                <h2 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">Patrons</h2>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1 border-emerald-200 dark:border-slate-700 sm:flex-none" onClick={() => handleExport("patrons")}>
                  <Download className="mr-2 h-4 w-4" />
                  Export CSV
                </Button>
                <Button className="flex-1 bg-emerald-600 text-white hover:bg-emerald-700 sm:flex-none" onClick={() => { setEditingPatron(null); setPatronFormOpen(true); }}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Patron
                </Button>
              </div>
            </div>
            {isLoading ? (
              <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-xl border border-emerald-100 bg-white text-muted-foreground dark:border-slate-800 dark:bg-slate-900">
                <OrcaLoader />
                <span>Loading patrons...</span>
              </div>
            ) : (
              <PatronTable
                patrons={patrons}
                books={books}
                onEdit={openEditPatron}
                onDelete={(patron) => setDeletePatronConfirm(patron)}
                onExtend={handleExtendBook}
              />
            )}
          </section>
        )}

        {page === "transactions" && (
          <section>
            <div className="mb-5">
              <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300">Circulation</p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">Transactions</h2>
            </div>
            {isLoading ? (
              <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-xl border border-emerald-100 bg-white text-muted-foreground dark:border-slate-800 dark:bg-slate-900">
                <OrcaLoader />
                <span>Loading transactions...</span>
              </div>
            ) : (
              <div className="page-transition">
                <TransactionPanel books={books} patrons={patrons} onBorrow={handleBorrow} onReturn={handleReturn} />
                <TransactionHistory />
              </div>
            )}
          </section>
        )}

        {page === "queue" && (
          <section>
            <div className="mb-5">
              <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300">
                {role === "admin" ? "Notifications" : "Borrowing"}
              </p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
                {role === "admin" ? "Borrow request queue" : "My borrow requests"}
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                {role === "admin"
                  ? "Review requests in order. Approving the first request checks the book out to that student."
                  : "Your request position is based on when you submitted it. An administrator will review it."}
              </p>
            </div>
            <BorrowQueue role={role} />
          </section>
        )}

        {page === "history" && role === "student" && (
          <section>
            <div className="mb-5">
              <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300">Student portal</p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
                My Borrowing History
              </h2>
            </div>
            <TransactionHistory studentView />
          </section>
        )}
      </main>

      <BrandFooter />

      {/* Forms */}
      <BookForm
        book={editingBook}
        open={bookFormOpen}
        onClose={closeBookForm}
        onSubmit={editingBook ? handleUpdateBook : handleAddBook}
      />
      <PatronForm
        patron={editingPatron}
        open={patronFormOpen}
        onClose={closePatronForm}
        onSubmit={editingPatron ? handleUpdatePatron : handleAddPatron}
      />

      {/* Confirm Dialogs */}
      <ConfirmDialog
        open={!!deleteBookConfirm}
        title="Delete Book"
        description={`Are you sure you want to delete "${deleteBookConfirm?.title}"? This action cannot be undone.`}
        confirmText="Delete"
        variant="destructive"
        onConfirm={() => deleteBookConfirm && handleDeleteBook(deleteBookConfirm)}
        onCancel={() => setDeleteBookConfirm(null)}
      />
      <ConfirmDialog
        open={!!deletePatronConfirm}
        title="Delete Patron"
        description={`Are you sure you want to delete "${deletePatronConfirm?.name}"? This action cannot be undone.`}
        confirmText="Delete"
        variant="destructive"
        onConfirm={() => deletePatronConfirm && handleDeletePatron(deletePatronConfirm)}
        onCancel={() => setDeletePatronConfirm(null)}
      />

      <Dialog
        open={!!requestingBook}
        onOpenChange={(open) => {
          if (!open && !isSubmittingRequest) setRequestingBook(null)
        }}
      >
        <DialogContent>
          <form onSubmit={handleSubmitBorrowRequest} className="space-y-5">
            <DialogHeader>
              <DialogTitle>Request to borrow</DialogTitle>
              <DialogDescription>
                Choose how many days you need to borrow {requestingBook?.title ? `"${requestingBook.title}"` : "this book"}.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="requested-borrow-days">Borrowing period (1–14 days)</Label>
              <Input
                id="requested-borrow-days"
                type="number"
                min={1}
                max={14}
                step={1}
                required
                value={requestedDays}
                onChange={(event) => setRequestedDays(event.target.value)}
                disabled={isSubmittingRequest}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRequestingBook(null)} disabled={isSubmittingRequest}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmittingRequest}>
                {isSubmittingRequest ? "Submitting..." : "Submit request"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Toaster />
    </div>
  )
}
