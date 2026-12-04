import type { Route } from "next";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { LogoutButton } from "@/components/ui/logout-button";
import { requireCurrentUser } from "@/lib/auth/server";

const ADMIN_LINKS: { href: Route; label: string }[] = [
  { href: "/admin/requests", label: "Manage Requests" },
  { href: "/admin/settings", label: "Settings" }
];

// The phone tab bar's Account tab; on desktop the header already shows the user and sign-out
export default async function AccountPage() {
  const user = await requireCurrentUser();

  return (
    <div className="page-enter mx-auto max-w-xl space-y-5">
      <h1 className="font-brand text-2xl font-semibold tracking-tight">Account</h1>

      <Card className="space-y-4 p-4">
        <div>
          <p className="text-xs uppercase tracking-widest text-muted">Signed in as</p>
          <p className="mt-1 truncate text-base font-medium text-text">{user.username}</p>
        </div>
        <LogoutButton label="Sign out" />
      </Card>

      {user.role === "ADMIN" ? (
        <nav aria-label="Admin" className="divide-y divide-[var(--edge)] overflow-hidden rounded-3xl border border-[var(--edge)] bg-panel">
          {ADMIN_LINKS.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              className="flex min-h-12 items-center justify-between px-4 text-sm font-medium text-text transition-colors hover:bg-[var(--hover-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {label}
              <span aria-hidden className="text-muted">›</span>
            </Link>
          ))}
        </nav>
      ) : null}
    </div>
  );
}
