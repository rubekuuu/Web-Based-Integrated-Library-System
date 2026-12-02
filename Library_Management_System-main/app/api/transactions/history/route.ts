import { NextResponse } from "next/server"
import { loadTransactionHistory } from "@/lib/library-data"
import { getRequestSession, unauthorizedResponse } from "@/lib/auth"

export async function GET(request: Request) {
  const session = getRequestSession(request)
  if (!session) return unauthorizedResponse()
  try {
    const history = await loadTransactionHistory(session.role === "student" ? session.id : undefined)
    return NextResponse.json(history)
  } catch (error: any) {
    console.error("GET /api/transactions/history error:", error)
    return NextResponse.json({ success: false, message: error?.message || "Unable to load transaction history." }, { status: 500 })
  }
}
