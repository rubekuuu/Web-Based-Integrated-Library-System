import { LibraryDashboard } from "@/components/library/library-dashboard"
import { PageTransition } from "@/components/page-transition"
import { getAuthenticatedSession, SESSION_COOKIE, STUDENT_SESSION_COOKIE } from "@/lib/auth"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"

export default async function StudentHistoryPage() {
  const cookieStore = await cookies()
  const session = getAuthenticatedSession(
    cookieStore.get(SESSION_COOKIE)?.value,
    cookieStore.get(STUDENT_SESSION_COOKIE)?.value,
  )
  if (!session) redirect("/login")
  if (session.role !== "student") redirect("/")

  return (
    <PageTransition>
      <LibraryDashboard page="history" role="student" />
    </PageTransition>
  )
}
