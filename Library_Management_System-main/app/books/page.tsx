import { LibraryDashboard } from "@/components/library/library-dashboard"
import { PageTransition } from "@/components/page-transition"
import { getAuthenticatedSession, SESSION_COOKIE, STUDENT_SESSION_COOKIE } from "@/lib/auth"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"

export default async function BooksPage() {
  const cookieStore = await cookies()
  const session = getAuthenticatedSession(
    cookieStore.get(SESSION_COOKIE)?.value,
    cookieStore.get(STUDENT_SESSION_COOKIE)?.value,
  )
  if (!session) redirect("/login")

  return (
    <PageTransition>
      <LibraryDashboard page="books" role={session.role} />
    </PageTransition>
  )
}
