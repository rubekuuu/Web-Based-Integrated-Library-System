"use client"

import { useState } from "react"
import useSWR from "swr"
import type { BorrowRequest } from "@/lib/types"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { useToast } from "@/hooks/use-toast"
import { Check, ChevronLeft, ChevronRight, Clock3, ListOrdered, X } from "lucide-react"

const fetcher = async (url: string): Promise<BorrowRequest[]> => {
  const response = await fetch(url)
  const data = await response.json()
  if (!response.ok) throw new Error(data?.message || "Unable to load borrow requests.")
  return data
}

export function BorrowQueue({ role }: { role: "admin" | "student" }) {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [pageSizeInput, setPageSizeInput] = useState("10")
  const { data: requests, error, isLoading, mutate } = useSWR<BorrowRequest[]>("/api/borrow-requests", fetcher, {
    refreshInterval: 15000,
  })
  const { toast } = useToast()

  const handleAction = async (requestId: number, action: "approve" | "reject" | "cancel") => {
    let response: Response
    try {
      response = await fetch("/api/borrow-requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, action }),
      })
    } catch {
      toast({ title: "Unable to update request", description: "Please check your connection and try again.", variant: "destructive" })
      return
    }

    const result = await response.json().catch(() => null)
    if (!response.ok || !result?.success) {
      toast({
        title: "Unable to update request",
        description: result?.message || `The server returned an error (${response.status}).`,
        variant: "destructive",
      })
      return
    }
    toast({ title: "Request updated", description: result.message })
    await mutate()
  }

  const handlePageSizeChange = (value: string) => {
    setPageSizeInput(value)
    const parsed = Number(value)
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      setPageSize(parsed)
      setPage(1)
    }
  }

  if (error) {
    return <p role="alert" className="rounded-lg border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive">{error.message}</p>
  }
  if (isLoading) return <p className="py-12 text-center text-sm text-muted-foreground">Loading requests...</p>

  const items = requests ?? []
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize))
  const currentPage = Math.min(page, pageCount)
  const pageItems = items.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const firstItem = items.length === 0 ? 0 : (currentPage - 1) * pageSize + 1
  const lastItem = Math.min(currentPage * pageSize, items.length)
  return (
    <div className="space-y-3">
      {items.length === 0 ? (
        <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">
          {role === "admin" ? "No borrow requests have been submitted." : "You have not requested any books yet."}
        </CardContent></Card>
      ) : pageItems.map((item) => (
        <Card key={item.id} className="border-emerald-100 shadow-sm dark:border-slate-800">
          <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <p className="truncate font-semibold">{item.book_title}</p>
              <p className="text-sm text-muted-foreground">
                {role === "admin" ? `${item.patron_name} · Student ID ${item.patron_id}` : `Request #${item.id}`}
              </p>
              <p className="text-sm text-muted-foreground">Requested borrowing period: {item.requested_days} days</p>
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <Clock3 className="h-3.5 w-3.5" />
                {new Intl.DateTimeFormat("en-PH", {
                  dateStyle: "medium",
                  timeStyle: "short",
                  timeZone: "Asia/Manila",
                }).format(new Date(item.requested_at))}
                {item.status === "pending" && item.queue_position !== null && (
                  <span className="ml-2 inline-flex items-center gap-1">
                    <ListOrdered className="h-3.5 w-3.5" /> Queue #{item.queue_position}
                  </span>
                )}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                item.status === "pending" ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200" :
                  item.status === "approved" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" :
                    "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
              }`}>
                {item.status === "approved"
                  ? "Approved · Checked out"
                  : item.status === "cancelled"
                    ? "Cancelled"
                    : item.status}
              </span>
              {role === "student" && item.status === "pending" && (
                <Button size="sm" variant="outline" onClick={() => handleAction(item.id, "cancel")}>
                  <X className="mr-1 h-4 w-4" /> Cancel request
                </Button>
              )}
              {role === "admin" && item.status === "pending" && (
                <>
                  <Button
                    size="sm"
                    className="bg-emerald-600 text-white hover:bg-emerald-700"
                    disabled={item.queue_position !== 1 || item.book_status !== "Available"}
                    onClick={() => handleAction(item.id, "approve")}
                    title={
                      item.queue_position !== 1
                        ? "Process earlier requests first"
                        : item.book_status !== "Available"
                          ? "Book must be returned before this request can be approved"
                          : "Approve and check out the book"
                    }
                  >
                    <Check className="mr-1 h-4 w-4" /> Approve
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => handleAction(item.id, "reject")}>
                    <X className="mr-1 h-4 w-4" /> Reject
                  </Button>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      ))}
      {items.length > 0 && (
        <div className="flex flex-col gap-3 border-t border-emerald-100 pt-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            Showing {firstItem}–{lastItem} of {items.length} requests
          </p>
          <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
            <label htmlFor="borrow-queue-page-size" className="flex items-center gap-2 text-sm text-muted-foreground">
              Per page
              <Input
                id="borrow-queue-page-size"
                type="number"
                min="1"
                step="1"
                value={pageSizeInput}
                onChange={(event) => handlePageSizeChange(event.target.value)}
                onBlur={() => {
                  if (!Number.isSafeInteger(Number(pageSizeInput)) || Number(pageSizeInput) < 1) {
                    setPageSizeInput(String(pageSize))
                  }
                }}
                className="h-9 w-20"
                aria-label="Requests per page"
              />
            </label>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPage(currentPage - 1)}
                disabled={currentPage === 1}
                aria-label="Previous requests page"
              >
                <ChevronLeft className="h-4 w-4" />
                Previous
              </Button>
              <span className="whitespace-nowrap text-sm text-muted-foreground">
                Page {currentPage} of {pageCount}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPage(currentPage + 1)}
                disabled={currentPage === pageCount}
                aria-label="Next requests page"
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
