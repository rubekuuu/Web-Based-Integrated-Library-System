import { NextResponse } from "next/server"
import { forbiddenResponse, getRequestSession, unauthorizedResponse } from "@/lib/auth"
import {
  cancelBorrowRequest,
  createBorrowRequest,
  loadBorrowRequests,
  processBorrowRequest,
} from "@/lib/library-data"
import { DEFAULT_BORROW_REQUEST_DAYS, MAX_BORROW_REQUEST_DAYS } from "@/lib/constants"

function isBorrowRequestAction(value: unknown): value is "approve" | "reject" | "cancel" {
  return value === "approve" || value === "reject" || value === "cancel"
}

export async function GET(request: Request) {
  const session = getRequestSession(request)
  if (!session) return unauthorizedResponse()
  try {
    const requests = await loadBorrowRequests(session.role === "student" ? session.id : undefined)
    if (new URL(request.url).searchParams.get("summary") === "1") {
      const summary = { pendingCount: requests.filter((item) => item.status === "pending").length }
      if (session.role === "student") {
        return NextResponse.json({
          ...summary,
          requests: requests.map(({ id, status, book_title }) => ({ id, status, book_title })),
        })
      }
      return NextResponse.json(summary)
    }
    return NextResponse.json(requests)
  } catch (error) {
    console.error("GET /api/borrow-requests error:", error)
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "Unable to load borrow requests." },
      { status: 500 },
    )
  }
}

export async function POST(request: Request) {
  const session = getRequestSession(request)
  if (!session) return unauthorizedResponse()
  if (session.role !== "student") return forbiddenResponse()
  try {
    const body: unknown = await request.json()
    const bookId = body && typeof body === "object" && "bookId" in body ? Number(body.bookId) : NaN
    const requestedDays = body && typeof body === "object" && "requestedDays" in body
      ? Number(body.requestedDays)
      : DEFAULT_BORROW_REQUEST_DAYS
    if (!Number.isSafeInteger(bookId) || bookId < 1) {
      return NextResponse.json({ success: false, message: "A valid book ID is required." }, { status: 400 })
    }
    if (!Number.isSafeInteger(requestedDays) || requestedDays < 1 || requestedDays > MAX_BORROW_REQUEST_DAYS) {
      return NextResponse.json({ success: false, message: "Choose a borrowing period between 1 and 14 days." }, { status: 400 })
    }
    const result = await createBorrowRequest(bookId, session.id, requestedDays)
    return NextResponse.json(result, { status: result.success ? 201 : 400 })
  } catch (error) {
    console.error("POST /api/borrow-requests error:", error)
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "Unable to submit borrow request." },
      { status: 500 },
    )
  }
}

export async function PATCH(request: Request) {
  const session = getRequestSession(request)
  if (!session) return unauthorizedResponse()
  try {
    const body: unknown = await request.json()
    const requestId = body && typeof body === "object" && "requestId" in body ? Number(body.requestId) : NaN
    const action = body && typeof body === "object" && "action" in body ? body.action : null
    if (!Number.isSafeInteger(requestId) || requestId < 1 || !isBorrowRequestAction(action)) {
      return NextResponse.json({ success: false, message: "A valid request ID and action are required." }, { status: 400 })
    }
    if (session.role === "student") {
      if (action !== "cancel") return forbiddenResponse()
      const result = await cancelBorrowRequest(requestId, session.id)
      return NextResponse.json(result, { status: result.success ? 200 : 400 })
    }
    if (action === "cancel") return forbiddenResponse()
    const result = await processBorrowRequest(requestId, action)
    return NextResponse.json(result, { status: result.success ? 200 : 400 })
  } catch (error) {
    console.error("PATCH /api/borrow-requests error:", error)
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "Unable to process borrow request." },
      { status: 500 },
    )
  }
}
