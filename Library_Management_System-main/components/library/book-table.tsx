"use client"

import { useState } from "react"
import useSWR from "swr"
import type { Book, BookRatingSummary } from "@/lib/types"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { BookCover } from "./book-cover"
import { Pencil, Trash2, Search, ChevronUp, ChevronDown, ChevronLeft, ChevronRight, Send, Star } from "lucide-react"
import { MAX_BORROWED_BOOKS_PER_PATRON } from "@/lib/constants"
import { useToast } from "@/hooks/use-toast"

const PAGE_SIZE = 20
const fetchRatings = async (url: string): Promise<BookRatingSummary[]> => {
  const response = await fetch(url)
  const data = await response.json()
  if (!response.ok) throw new Error(data?.message || "Unable to load book ratings.")
  return data
}

interface BookTableProps {
  books: Book[]
  role: "admin" | "student"
  onEdit: (book: Book) => void
  onDelete: (book: Book) => void
  onRequestBorrow: (book: Book) => void
}

type SortField = "id" | "title" | "author" | "genre" | "year" | "status" | "due_return_date"
type SortDirection = "asc" | "desc"

function formatBorrowedDate(value: string | null) {
  if (!value) return "-"

  const timestamp = /(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
    ? value
    : `${value.replace(" ", "T")}Z`
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return value

  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(date)
}

export function BookTable({ books, role, onEdit, onDelete, onRequestBorrow }: BookTableProps) {
  const safeBooks = Array.isArray(books) ? books : []
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState<"all" | "Available" | "Checked Out" | "Overdue">("all")
  const [sortField, setSortField] = useState<SortField>("id")
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc")
  const [page, setPage] = useState(1)
  const [savingRatingBookId, setSavingRatingBookId] = useState<number | null>(null)
  const { toast } = useToast()
  const { data: bookRatings, error: ratingsError, mutate: mutateRatings } = useSWR<BookRatingSummary[]>(
    "/api/ratings",
    fetchRatings,
    { refreshInterval: 15000 },
  )
  const ratingsByBookId = new Map((bookRatings ?? []).map((rating) => [rating.book_id, rating]))

  const handleRate = async (bookId: number, rating: number) => {
    setSavingRatingBookId(bookId)
    try {
      let response: Response
      try {
        response = await fetch("/api/ratings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bookId, rating }),
        })
      } catch {
        toast({ title: "Unable to save rating", description: "Please check your connection and try again.", variant: "destructive" })
        return
      }

      const result = await response.json().catch(() => null)
      if (!response.ok || !result?.success) {
        toast({
          title: "Unable to save rating",
          description: result?.message || `The server returned an error (${response.status}).`,
          variant: "destructive",
        })
        return
      }

      toast({ title: "Rating saved", description: `You rated this book ${rating} out of 5 stars.` })
      try {
        await mutateRatings()
      } catch {
        toast({
          title: "Rating saved",
          description: "Your rating was saved, but the latest ratings could not be refreshed.",
          variant: "destructive",
        })
      }
    } finally {
      setSavingRatingBookId(null)
    }
  }

  const filteredBooks = safeBooks
    .filter((book) => {
      const matchesSearch =
        book.title.toLowerCase().includes(search.toLowerCase()) ||
        book.author.toLowerCase().includes(search.toLowerCase()) ||
        book.genre.toLowerCase().includes(search.toLowerCase()) ||
        book.id.toString().includes(search)
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "Overdue" ? book.is_overdue : book.status === statusFilter)
      return matchesSearch && matchesStatus
    })
    .sort((a, b) => {
      let comparison = 0
      if (sortField === "id") comparison = a.id - b.id
      else if (sortField === "year") comparison = a.year - b.year
      else if (sortField === "title") comparison = a.title.localeCompare(b.title)
      else if (sortField === "author") comparison = a.author.localeCompare(b.author)
      else if (sortField === "genre") comparison = a.genre.localeCompare(b.genre)
      else if (sortField === "status") comparison = a.status.localeCompare(b.status)
      else if (sortField === "due_return_date") comparison = (a.due_return_date || "").localeCompare(b.due_return_date || "")
      return sortDirection === "asc" ? comparison : -comparison
    })

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection(sortDirection === "asc" ? "desc" : "asc")
    } else {
      setSortField(field)
      setSortDirection("asc")
    }
    setPage(1)
  }

  const pageCount = Math.max(1, Math.ceil(filteredBooks.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageBooks = filteredBooks.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const firstResult = filteredBooks.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1
  const lastResult = Math.min(currentPage * PAGE_SIZE, filteredBooks.length)

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) return null
    return sortDirection === "asc" ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by title, author, genre, or ID..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
            className="pl-9"
          />
        </div>
        <div className="flex gap-2">
          <Button
            variant={statusFilter === "all" ? "default" : "outline"}
            size="sm"
            onClick={() => {
              setStatusFilter("all")
              setPage(1)
            }}
          >
            All
          </Button>
          <Button
            variant={statusFilter === "Available" ? "default" : "outline"}
            size="sm"
            onClick={() => {
              setStatusFilter("Available")
              setPage(1)
            }}
          >
            Available
          </Button>
          <Button
            variant={statusFilter === "Checked Out" ? "default" : "outline"}
            size="sm"
            onClick={() => {
              setStatusFilter("Checked Out")
              setPage(1)
            }}
          >
            Checked Out
          </Button>
          <Button
            variant={statusFilter === "Overdue" ? "default" : "outline"}
            size="sm"
            onClick={() => {
              setStatusFilter("Overdue")
              setPage(1)
            }}
          >
            Overdue
          </Button>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-card text-card-foreground shadow-sm">
        <Table className="min-w-[92rem] table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead className="w-16 cursor-pointer" onClick={() => handleSort("id")}>
                <div className="flex items-center gap-1">ID <SortIcon field="id" /></div>
              </TableHead>
              <TableHead className="w-[15rem] cursor-pointer" onClick={() => handleSort("title")}>
                <div className="flex items-center gap-1">Title <SortIcon field="title" /></div>
              </TableHead>
              <TableHead className="w-[10.5rem]">Rating</TableHead>
              <TableHead className="w-[8.5rem] cursor-pointer" onClick={() => handleSort("author")}>
                <div className="flex items-center gap-1">Author <SortIcon field="author" /></div>
              </TableHead>
              <TableHead className="w-[6.5rem] cursor-pointer" onClick={() => handleSort("genre")}>
                <div className="flex items-center gap-1">Genre <SortIcon field="genre" /></div>
              </TableHead>
              <TableHead className="w-16 cursor-pointer" onClick={() => handleSort("year")}>
                <div className="flex items-center gap-1">Year <SortIcon field="year" /></div>
              </TableHead>
              <TableHead className="w-28 cursor-pointer" onClick={() => handleSort("status")}>
                <div className="flex items-center gap-1">Status <SortIcon field="status" /></div>
              </TableHead>
              <TableHead className="w-[10.5rem]">Borrowed Date &amp; Time</TableHead>
              <TableHead className="w-[6.5rem] cursor-pointer" onClick={() => handleSort("due_return_date")}>
                <div className="flex items-center gap-1">Due Date <SortIcon field="due_return_date" /></div>
              </TableHead>
              <TableHead className="sticky right-0 z-20 w-[9rem] bg-muted/50 text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredBooks.length === 0 ? (
              <TableRow>
                <TableCell colSpan={10} className="h-24 text-center text-muted-foreground">
                  No books found.
                </TableCell>
              </TableRow>
            ) : (
              pageBooks.map((book) => (
                <TableRow key={book.id} className="group">
                  <TableCell className="w-16 font-medium">{book.id}</TableCell>
                  <TableCell className="w-[15rem] max-w-[15rem] overflow-hidden">
                    <div className="flex min-w-0 items-center gap-3">
                      <BookCover
                        bookId={book.id}
                        src={book.cover_image}
                        title={book.title}
                        author={book.author}
                        year={book.year}
                        genre={book.genre}
                        className="h-14 w-10 rounded-md"
                      />
                      <span className="block min-w-0 flex-1 truncate font-medium" title={book.title}>
                        {book.title}
                      </span>
                    </div>
                  </TableCell>
                  {(() => {
                    const summary = ratingsByBookId.get(book.id)
                    const canRate = role === "student" && summary?.can_rate === true
                    const shownRating = canRate
                      ? summary?.my_rating ?? 0
                      : Math.round(summary?.average_rating ?? 0)
                    return (
                      <TableCell className="w-[10.5rem]">
                        <div className="flex items-center gap-1">
                          <div
                            className="flex items-center"
                            role={canRate ? "group" : "img"}
                            aria-label={canRate ? `Rate ${book.title}` : `Average rating for ${book.title}`}
                          >
                            {Array.from({ length: 5 }, (_, index) => {
                              const value = index + 1
                              const star = (
                                <Star
                                  className={`h-4 w-4 ${value <= shownRating ? "fill-amber-400 text-amber-500" : "text-slate-300 dark:text-slate-600"}`}
                                  aria-hidden="true"
                                />
                              )
                              return canRate ? (
                                <button
                                  key={value}
                                  type="button"
                                  className="rounded-sm p-0.5 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:cursor-wait disabled:opacity-50"
                                  aria-label={`Rate ${book.title} ${value} out of 5 stars`}
                                  disabled={savingRatingBookId === book.id}
                                  onClick={() => void handleRate(book.id, value)}
                                >
                                  {star}
                                </button>
                              ) : (
                                <span key={value}>{star}</span>
                              )
                            })}
                          </div>
                          <span className="text-xs tabular-nums text-muted-foreground">
                            {summary?.average_rating == null ? "—" : summary.average_rating.toFixed(1)}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                          {role === "student"
                            ? canRate
                              ? summary?.my_rating == null
                                ? "Rate after reading"
                                : `Your rating: ${summary.my_rating}/5`
                              : "Borrow to rate"
                            : `${summary?.rating_count ?? 0} rating${summary?.rating_count === 1 ? "" : "s"}`}
                        </p>
                      </TableCell>
                    )
                  })()}
                  <TableCell className="w-[8.5rem] max-w-[8.5rem] overflow-hidden">
                    <span className="block truncate" title={book.author}>{book.author}</span>
                  </TableCell>
                  <TableCell className="w-[6.5rem] max-w-[6.5rem] overflow-hidden">
                    <span className="block truncate" title={book.genre}>{book.genre}</span>
                  </TableCell>
                  <TableCell className="w-16">{book.year}</TableCell>
                  <TableCell className="w-28">
                    <Badge
                      variant={book.status === "Available" && !book.is_overdue ? "default" : "secondary"}
                      className={
                        book.is_overdue
                          ? "bg-red-600 hover:bg-red-700 text-white"
                          : book.status === "Available"
                            ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                            : "bg-amber-600 hover:bg-amber-700 text-white"
                      }
                    >
                      {book.is_overdue ? "Overdue" : book.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="w-[10.5rem] text-muted-foreground text-sm">
                    {formatBorrowedDate(book.borrowed_date)}
                  </TableCell>
                  <TableCell className={`w-[6.5rem] text-sm ${book.is_overdue ? "font-medium text-red-600" : "text-muted-foreground"}`}>
                    {book.due_return_date || "-"}
                  </TableCell>
                  <TableCell className="sticky right-0 z-10 w-[9rem] bg-card text-right group-hover:bg-zinc-100/70 dark:group-hover:bg-zinc-800/60">
                    {role === "admin" ? (
                      <div className="flex justify-end gap-2">
                        <Button variant="ghost" size="icon" onClick={() => onEdit(book)} aria-label={`Edit ${book.title}`}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => onDelete(book)}
                          disabled={book.status === "Checked Out" || (book.reservation_count ?? 0) > 0}
                          aria-label={`Delete ${book.title}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        variant={book.my_request_status === "pending" ? "secondary" : "default"}
                        className={book.my_request_status === "pending" ? "" : "bg-emerald-600 text-white hover:bg-emerald-700"}
                        disabled={
                          book.status !== "Available" ||
                          book.my_request_status === "pending" ||
                          book.student_borrow_limit_reached === true
                        }
                        title={
                          book.student_borrow_limit_reached
                            ? `You have reached the ${MAX_BORROWED_BOOKS_PER_PATRON}-book limit. Return a book before requesting another.`
                            : undefined
                        }
                        onClick={() => onRequestBorrow(book)}
                      >
                        <Send className="mr-1 h-3.5 w-3.5" />
                        {book.my_request_status === "pending"
                          ? "Requested"
                          : book.student_borrow_limit_reached
                            ? "Limit reached"
                            : book.status === "Available"
                              ? "Request"
                              : "Unavailable"}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      {ratingsError && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          Unable to load book ratings: {ratingsError.message}
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        Showing {firstResult}–{lastResult} of {filteredBooks.length} matching books ({safeBooks.length} total)
      </p>
      {pageCount > 1 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            Page {currentPage} of {pageCount} · {PAGE_SIZE} books per page
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPage(currentPage - 1)}
              disabled={currentPage === 1}
              aria-label="Previous books page"
            >
              <ChevronLeft className="h-4 w-4" />
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPage(currentPage + 1)}
              disabled={currentPage === pageCount}
              aria-label="Next books page"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
