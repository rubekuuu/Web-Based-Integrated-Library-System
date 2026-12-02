import { NextResponse } from "next/server"
import {
  createStudentSessionToken,
  hasSessionSecret,
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  STUDENT_SESSION_COOKIE,
  verifyStudentCredentials,
} from "@/lib/auth"

export async function POST(request: Request) {
  if (!hasSessionSecret()) {
    return NextResponse.json({ success: false, message: "Student sign-in is not configured." }, { status: 503 })
  }

  const body: unknown = await request.json().catch(() => null)
  const id = body && typeof body === "object" && "id" in body ? Number(body.id) : NaN
  const password = body && typeof body === "object" && "password" in body && typeof body.password === "string"
    ? body.password
    : ""
  if (!Number.isSafeInteger(id) || id < 1 || !password || password.length > 128) {
    return NextResponse.json({ success: false, message: "Student ID and password are required." }, { status: 400 })
  }

  try {
    const studentId = await verifyStudentCredentials(id, password)
    if (!studentId) {
      return NextResponse.json({ success: false, message: "Invalid student ID or password." }, { status: 401 })
    }

    const response = NextResponse.json({ success: true })
    response.cookies.set(STUDENT_SESSION_COOKIE, createStudentSessionToken(studentId), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_MAX_AGE,
    })
    response.cookies.set(SESSION_COOKIE, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    })
    return response
  } catch (error) {
    console.error("POST /api/auth/student-login error:", error)
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "Unable to sign in." },
      { status: 500 },
    )
  }
}
