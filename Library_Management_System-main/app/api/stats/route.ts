import { NextResponse } from "next/server"
import { getBookHighlights, getStatistics } from "@/lib/library-data"
import { getRequestSession, unauthorizedResponse } from "@/lib/auth"

export async function GET(request: Request) {
  const session = getRequestSession(request)
  if (!session) return unauthorizedResponse()
  const stats = session.role === "admin" ? await getStatistics() : await getBookHighlights()
  return NextResponse.json(stats)
}
