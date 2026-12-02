import { AdminLoginForm } from "@/components/library/admin-login-form"
import { PageTransition } from "@/components/page-transition"
import { getAuthenticatedSession, SESSION_COOKIE, STUDENT_SESSION_COOKIE } from "@/lib/auth"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"

export default async function LoginPage() {
  const cookieStore = await cookies()
  const session = getAuthenticatedSession(
    cookieStore.get(SESSION_COOKIE)?.value,
    cookieStore.get(STUDENT_SESSION_COOKIE)?.value,
  )
  if (session) redirect("/")

  return (
    <PageTransition>
      <AdminLoginForm />
    </PageTransition>
  )
}
