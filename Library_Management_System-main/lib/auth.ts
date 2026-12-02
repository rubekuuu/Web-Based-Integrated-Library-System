import { pbkdf2Sync, timingSafeEqual, createHmac, randomBytes } from "crypto"
import { NextResponse } from "next/server"
import adminsData from "@/data/admins.json"
import { ensureDatabaseSchema, sql } from "@/lib/database"

const SESSION_COOKIE = "library_admin_session"
const STUDENT_SESSION_COOKIE = "library_student_session"
export const SESSION_MAX_AGE = 60 * 60 * 8
const PASSWORD_ITERATIONS = 310000

export type AuthenticatedSession =
  | { role: "admin"; id: string }
  | { role: "student"; id: number }

type AdminCredential = {
  id: string
  salt: string
  passwordHash: string
  iterations: number
}

function sessionSecret() {
  const secret = process.env.LIBRARY_SESSION_SECRET
  if (!secret) {
    throw new Error("LIBRARY_SESSION_SECRET must be configured before admin authentication can be used.")
  }
  return secret
}

export function hasSessionSecret() {
  return Boolean(process.env.LIBRARY_SESSION_SECRET)
}

function sign(payload: string) {
  return createHmac("sha256", sessionSecret()).update(payload).digest("base64url")
}

export function createSessionToken(adminId: string) {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE
  const payload = `${adminId}.${expiresAt}`
  return `${payload}.${sign(payload)}`
}

function verifySignedToken(token: string | undefined, role: "admin" | "student") {
  if (!token) return false

  const [adminId, expiryText, signature, ...rest] = token.split(".")
  if (
    rest.length > 0 ||
    !/^[A-Za-z0-9_-]+$/.test(adminId ?? "") ||
    !/^\d+$/.test(expiryText ?? "") ||
    !/^[A-Za-z0-9_-]+$/.test(signature ?? "")
  ) {
    return false
  }

  const expiresAt = Number(expiryText)
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000)) return false

  const expected = Buffer.from(sign(role === "student" ? `student.${adminId}.${expiryText}` : `${adminId}.${expiryText}`))
  const received = Buffer.from(signature)
  return expected.length === received.length && timingSafeEqual(expected, received)
}

export function verifySessionToken(token?: string) {
  return verifySignedToken(token, "admin")
}

export function createStudentSessionToken(studentId: number) {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE
  const payload = `${studentId}.${expiresAt}`
  return `${payload}.${sign(`student.${payload}`)}`
}

export function verifyStudentSessionToken(token?: string) {
  if (!verifySignedToken(token, "student")) return false
  const studentId = Number(token?.split(".")[0])
  return Number.isSafeInteger(studentId) && studentId > 0
}

export function getAuthenticatedSession(adminToken?: string, studentToken?: string): AuthenticatedSession | null {
  if (verifySessionToken(adminToken)) {
    const id = adminToken!.split(".")[0]
    return { role: "admin", id }
  }
  if (verifyStudentSessionToken(studentToken)) {
    return { role: "student", id: Number(studentToken!.split(".")[0]) }
  }
  return null
}

function readCookie(request: Request, name: string) {
  return (request.headers.get("cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1)
}

export function getRequestSession(request: Request) {
  return getAuthenticatedSession(readCookie(request, SESSION_COOKIE), readCookie(request, STUDENT_SESSION_COOKIE))
}

export function isAuthenticatedRequest(request: Request) {
  return getRequestSession(request) !== null
}

export function isAdminRequest(request: Request) {
  return getRequestSession(request)?.role === "admin"
}

export function isStudentRequest(request: Request) {
  return getRequestSession(request)?.role === "student"
}

export function unauthorizedResponse() {
  return NextResponse.json({ success: false, message: "Authentication is required." }, { status: 401 })
}

export function forbiddenResponse() {
  return NextResponse.json({ success: false, message: "Administrator access is required." }, { status: 403 })
}

export function hashStudentPassword(password: string) {
  const salt = randomBytes(16).toString("hex")
  const passwordHash = pbkdf2Sync(password, salt, PASSWORD_ITERATIONS, 32, "sha256").toString("hex")
  return { salt, passwordHash, iterations: PASSWORD_ITERATIONS }
}

export async function verifyStudentCredentials(id: number, password: string) {
  await ensureDatabaseSchema()
  const [student] = await sql`
    SELECT password_salt, password_hash, password_iterations
    FROM patrons
    WHERE id = ${id}
  `
  const salt = typeof student?.password_salt === "string" ? student.password_salt : "0".repeat(32)
  const expectedHash = typeof student?.password_hash === "string" ? student.password_hash : "0".repeat(64)
  const iterations = Number(student?.password_iterations ?? PASSWORD_ITERATIONS)
  if (!Number.isSafeInteger(iterations) || iterations < 100000 || iterations > 1000000) {
    throw new Error("Student credential record contains an invalid password hash configuration.")
  }
  const actualHash = pbkdf2Sync(password, salt, iterations, 32, "sha256")
  const expected = Buffer.from(expectedHash, "hex")
  const matches = expected.length === actualHash.length && timingSafeEqual(actualHash, expected)
  return student && typeof student.password_hash === "string" && matches ? id : null
}

export async function verifyAdminCredentials(id: string, password: string) {
  const admins = adminsData as AdminCredential[]
  const admin = admins.find((entry) => entry.id === id)
  const salt = admin?.salt ?? "0".repeat(32)
  const expectedHash = admin?.passwordHash ?? "0".repeat(64)
  const iterations = admin?.iterations ?? 310000

  if (!Number.isSafeInteger(iterations) || iterations < 100000 || iterations > 1000000) {
    throw new Error("Admin credential file contains an invalid password hash configuration.")
  }

  const actualHash = pbkdf2Sync(password, salt, iterations, 32, "sha256")
  const expected = Buffer.from(expectedHash, "hex")
  if (expected.length !== actualHash.length) {
    throw new Error("Admin credential file contains an invalid password hash.")
  }

  return admin && timingSafeEqual(actualHash, expected) ? admin.id : null
}

export { SESSION_COOKIE, STUDENT_SESSION_COOKIE }
