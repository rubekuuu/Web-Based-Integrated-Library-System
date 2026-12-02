import { NextResponse } from "next/server"
import { loadPatrons, addPatron, updatePatron, deletePatron, type StudentPasswordHash } from "@/lib/library-data"
import { forbiddenResponse, getRequestSession, hashStudentPassword, unauthorizedResponse } from "@/lib/auth"

export async function GET(request: Request) {
  const session = getRequestSession(request)
  if (!session) return unauthorizedResponse()
  if (session.role !== "admin") return forbiddenResponse()
  const patrons = await loadPatrons()
  return NextResponse.json(patrons)
}

export async function POST(request: Request) {
  const session = getRequestSession(request)
  if (!session) return unauthorizedResponse()
  if (session.role !== "admin") return forbiddenResponse()
  const body = await request.json()
  const { id, name, password } = body
  
  if (!Number.isSafeInteger(Number(id)) || Number(id) < 1 || typeof name !== "string" || !name.trim()) {
    return NextResponse.json({ success: false, message: "A positive whole-number ID and name are required." }, { status: 400 })
  }
  let studentPassword: StudentPasswordHash | undefined
  if (password !== undefined) {
    if (typeof password !== "string" || password.length < 8 || password.length > 128) {
      return NextResponse.json({ success: false, message: "A student password must be between 8 and 128 characters." }, { status: 400 })
    }
    studentPassword = hashStudentPassword(password)
  }
  
  const result = await addPatron(Number(id), name.trim(), studentPassword)
  return NextResponse.json(result, { status: result.success ? 201 : 409 })
}

export async function PUT(request: Request) {
  const session = getRequestSession(request)
  if (!session) return unauthorizedResponse()
  if (session.role !== "admin") return forbiddenResponse()
  const body = await request.json()
  const { id, name, password } = body
  
  if (!Number.isSafeInteger(Number(id)) || Number(id) < 1 || typeof name !== "string" || !name.trim()) {
    return NextResponse.json({ success: false, message: "ID and name are required." }, { status: 400 })
  }
  if (password !== undefined && (typeof password !== "string" || password.length < 8 || password.length > 128)) {
    return NextResponse.json({ success: false, message: "A student password must be between 8 and 128 characters." }, { status: 400 })
  }
  
  const result = await updatePatron(Number(id), name.trim(), password ? hashStudentPassword(password) : undefined)
  return NextResponse.json(result, { status: result.success ? 200 : 404 })
}

export async function DELETE(request: Request) {
  const session = getRequestSession(request)
  if (!session) return unauthorizedResponse()
  if (session.role !== "admin") return forbiddenResponse()
  const { searchParams } = new URL(request.url)
  const id = searchParams.get("id")
  
  if (!id) {
    return NextResponse.json({ success: false, message: "Patron ID is required." }, { status: 400 })
  }
  
  const result = await deletePatron(Number(id))
  return NextResponse.json(result, { status: result.success ? 200 : 400 })
}
