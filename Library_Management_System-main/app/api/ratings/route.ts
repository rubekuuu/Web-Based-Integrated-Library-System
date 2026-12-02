import { NextResponse } from "next/server"
import { forbiddenResponse, getRequestSession, unauthorizedResponse } from "@/lib/auth"
import { loadBookRatings, saveBookRating } from "@/lib/library-data"

export async function GET(request: Request) {
  const session = getRequestSession(request)
  if (!session) return unauthorizedResponse()

  try {
    const ratings = await loadBookRatings(session.role === "student" ? session.id : undefined)
    return NextResponse.json(ratings)
  } catch (error) {
    console.error("GET /api/ratings error:", error)
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "Unable to load book ratings." },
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
    const rating = body && typeof body === "object" && "rating" in body ? Number(body.rating) : NaN
    if (!Number.isSafeInteger(bookId) || bookId < 1 || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      return NextResponse.json({ success: false, message: "A valid book ID and a rating from 1 to 5 are required." }, { status: 400 })
    }

    const result = await saveBookRating(bookId, session.id, rating)
    return NextResponse.json(result, { status: result.success ? 200 : 400 })
  } catch (error) {
    console.error("POST /api/ratings error:", error)
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "Unable to save book rating." },
      { status: 500 },
    )
  }
}
