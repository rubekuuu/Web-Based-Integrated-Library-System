import { NextResponse } from "next/server"
import { forbiddenResponse, getRequestSession, unauthorizedResponse } from "@/lib/auth"
import { getPatronById } from "@/lib/library-data"

export async function GET(request: Request) {
  const session = getRequestSession(request)
  if (!session) return unauthorizedResponse()
  if (session.role !== "student") return forbiddenResponse()

  try {
    const patron = await getPatronById(session.id)
    if (!patron) {
      return NextResponse.json({ success: false, message: "Student account was not found." }, { status: 404 })
    }
    return NextResponse.json({ name: patron.name })
  } catch (error) {
    console.error("GET /api/auth/profile error:", error)
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "Unable to load student profile." },
      { status: 500 },
    )
  }
}
