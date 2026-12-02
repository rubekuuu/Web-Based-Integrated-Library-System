"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { createPortal } from "react-dom"
import useSWR from "swr"
import { ArrowLeftRight, BookOpen, ChevronDown, CircleUserRound, History, Home, ListOrdered, LogOut, Users } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import type { BorrowRequest } from "@/lib/types"
import { ThemeToggle } from "./theme-toggle"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ConfirmDialog } from "./confirm-dialog"

const adminNavigation = [
  { name: "Home", href: "/", icon: Home },
  { name: "Books", href: "/books", icon: BookOpen },
  { name: "Patrons", href: "/patrons", icon: Users },
  { name: "Transactions", href: "/transactions", icon: ArrowLeftRight },
]

const studentNavigation = [
  { name: "Home", href: "/", icon: Home },
  { name: "Books", href: "/books", icon: BookOpen },
]

type QueueSummary = {
  pendingCount: number
  requests?: Pick<BorrowRequest, "id" | "status" | "book_title">[]
}

type StudentProfile = { name: string }

function StudentAccountMenu({
  name,
  compact = false,
  onSignOut,
}: {
  name: string
  compact?: boolean
  onSignOut: () => void
}) {
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false)

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={compact
              ? "flex min-h-14 w-full min-w-0 flex-col items-center justify-center gap-1 rounded-lg text-[10px] font-medium text-slate-500 dark:text-slate-400"
              : "inline-flex min-w-0 max-w-48 items-center gap-2 rounded-lg border border-emerald-200 px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 dark:border-slate-700 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800 dark:hover:text-emerald-300"
            }
            aria-label={`Account menu for ${name}`}
          >
            {compact ? (
              <>
                <span className="rounded-md p-1.5"><CircleUserRound className="h-4 w-4" /></span>
                <span className="max-w-full truncate">{name}</span>
              </>
            ) : (
              <>
                <CircleUserRound className="h-4 w-4 shrink-0" />
                <span className="truncate">{name}</span>
                <ChevronDown className="h-4 w-4 shrink-0" />
              </>
            )}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side={compact ? "top" : "bottom"} sideOffset={8} className="w-56">
          <DropdownMenuLabel className="font-normal">
            <span className="block text-xs text-muted-foreground">Signed in as</span>
            <span className="block truncate font-medium text-foreground">{name}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href="/history">
              <History className="h-4 w-4" />
              My Borrowing History
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setLogoutConfirmOpen(true)}>
            <LogOut className="h-4 w-4" />
            Sign Out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={logoutConfirmOpen}
        title="Sign out?"
        description="Are you sure you want to sign out of your student account?"
        confirmText="Sign Out"
        cancelText="Stay logged in"
        variant="destructive"
        onConfirm={() => {
          setLogoutConfirmOpen(false)
          onSignOut()
        }}
        onCancel={() => setLogoutConfirmOpen(false)}
      />
    </>
  )
}

export function LibraryNavigation({ role }: { role: "admin" | "student" }) {
  const pathname = usePathname()
  const { toast } = useToast()
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null)
  const previousRequests = useRef<Map<number, BorrowRequest["status"]> | null>(null)
  const navigation = role === "admin" ? adminNavigation : studentNavigation
  const { data: queueSummary } = useSWR<QueueSummary>(
    "/api/borrow-requests?summary=1",
    async (url: string) => {
      const response = await fetch(url)
      if (!response.ok) throw new Error("Unable to load borrow-request notifications.")
      return response.json()
    },
    { refreshInterval: 15000 },
  )
  const { data: studentProfile, error: profileError } = useSWR<StudentProfile>(
    role === "student" ? "/api/auth/profile" : null,
    async (url: string) => {
      const response = await fetch(url)
      const data = await response.json()
      if (!response.ok) throw new Error(data?.message || "Unable to load student account.")
      return data
    },
  )
  const studentName = studentProfile?.name ?? "Student"

  useEffect(() => {
    if (role !== "student" || !queueSummary?.requests) return

    const previous = previousRequests.current
    if (previous) {
      for (const request of queueSummary.requests) {
        if (previous.get(request.id) === "pending" && request.status === "approved") {
          toast({
            title: "Borrow request approved",
            description: `"${request.book_title}" has been approved and checked out to you.`,
          })
        }
      }
    }

    previousRequests.current = new Map(queueSummary.requests.map((request) => [request.id, request.status]))
  }, [queueSummary, role, toast])

  useEffect(() => {
    if (role === "student" && profileError) {
      toast({
        title: "Unable to load student account",
        description: profileError.message,
        variant: "destructive",
      })
    }
  }, [profileError, role, toast])

  useEffect(() => {
    setPortalTarget(document.body)
  }, [])

  const handleSignOut = async () => {
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" })
      if (!response.ok) throw new Error("Sign out request failed.")
      window.location.assign("/login")
    } catch {
      toast({
        title: "Unable to sign out",
        description: "Please try again.",
        variant: "destructive",
      })
    }
  }

  const linkClass = (href: string) =>
    `flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
      pathname === href
        ? "bg-emerald-600 text-white shadow-sm"
        : "text-slate-600 hover:bg-emerald-50 hover:text-emerald-800 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-emerald-300"
    }`

  return (
    <>
      <nav className="hidden items-center gap-1 md:flex" aria-label="Primary navigation">
        {navigation.map((item) => {
          const Icon = item.icon
          return (
            <Link key={item.href} href={item.href} className={linkClass(item.href)}>
              <Icon className="h-4 w-4" />
              <span>{item.name}</span>
            </Link>
          )
        })}
        <ThemeToggle />
        {role === "student" ? (
          <StudentAccountMenu name={studentName} onSignOut={handleSignOut} />
        ) : (
          <button
            type="button"
            onClick={handleSignOut}
            className="ml-1 flex items-center gap-2 rounded-lg border border-emerald-200 px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 dark:border-slate-700 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800 dark:hover:text-emerald-300"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        )}
      </nav>

      <nav
        className={`fixed inset-x-0 bottom-0 z-50 grid ${role === "admin" ? "grid-cols-6" : "grid-cols-4"} border-t border-emerald-100 bg-white/95 px-1 py-1 shadow-[0_-4px_18px_rgba(15,23,42,0.06)] backdrop-blur dark:border-slate-800 dark:bg-slate-950/95 md:hidden`}
        aria-label="Mobile navigation"
      >
        {navigation.map((item) => {
          const Icon = item.icon
          const active = pathname === item.href
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg text-[10px] font-medium ${
                active ? "text-emerald-700 dark:text-emerald-300" : "text-slate-500 dark:text-slate-400"
              }`}
            >
              <span className={`rounded-md p-1.5 ${active ? "bg-emerald-100 dark:bg-emerald-950" : ""}`}>
                <Icon className="h-4 w-4" />
              </span>
              {item.name}
            </Link>
          )
        })}
        <ThemeToggle compact />
        {role === "student" ? (
          <StudentAccountMenu name={studentName} compact onSignOut={handleSignOut} />
        ) : (
          <button
            type="button"
            onClick={handleSignOut}
            className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg text-[10px] font-medium text-slate-500 dark:text-slate-400"
          >
            <span className="rounded-md p-1.5">
              <LogOut className="h-4 w-4" />
            </span>
            Sign Out
          </button>
        )}
      </nav>
      {portalTarget && createPortal(
        <Link
          href="/queue"
          aria-label={role === "admin" ? "Open borrow request queue" : "Open my borrow requests"}
          className="group fixed bottom-20 right-4 z-[60] flex h-14 w-14 items-center justify-start overflow-hidden rounded-full bg-emerald-600 text-white shadow-lg shadow-emerald-950/25 transition-[width,background-color,box-shadow,transform] duration-[1500ms] ease-in-out hover:w-44 hover:scale-[1.03] hover:bg-emerald-700 hover:shadow-xl focus-visible:w-44 focus-visible:scale-[1.03] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300 active:scale-[0.98] md:bottom-6 md:right-6"
        >
          <span className="relative flex h-14 w-14 shrink-0 items-center justify-center">
            <ListOrdered className="h-6 w-6" />
            {(queueSummary?.pendingCount ?? 0) > 0 && (
              <span className="absolute right-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white ring-2 ring-emerald-600">
                {(queueSummary?.pendingCount ?? 0) > 99 ? "99+" : queueSummary?.pendingCount}
              </span>
            )}
          </span>
          <span className="translate-x-2 whitespace-nowrap pr-4 text-sm font-semibold opacity-0 transition-[opacity,transform] duration-[1500ms] ease-in-out group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100">
            {role === "admin" ? "Borrow Queue" : "My Requests"}
          </span>
        </Link>,
        portalTarget,
      )}
    </>
  )
}

