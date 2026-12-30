import type { Route } from "next";
import Link from "next/link";
import { NotificationSettings } from "@/components/account/notification-settings";
import { PushToggle } from "@/components/account/push-toggle";
import { Card } from "@/components/ui/card";
import { LogoutButton } from "@/components/ui/logout-button";
import { requireCurrentUser } from "@/lib/auth/server";
import { isEmailConfigured } from "@/lib/notifications/email";
import { getRuntimeConfig } from "@/lib/settings/store";

const ADMIN_LINKS: { href: Route; label: string }[] = [
  { href: "/admin/requests", label: "Manage Requests" },
  { href: "/admin/settings", label: "Settings" },
  { href: "/admin/people", label: "People" }
];

// The phone tab bar's Account tab; on desktop the header already shows the user and sign-out
export default async function AccountPage() {
  const user = await requireCurrentUser();
  const config = await getRuntimeConfig();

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

      <Card className="space-y-5 p-4">
        <h2 className="text-base font-semibold text-text">Notifications</h2>
        <NotificationSettings
          email={user.email}
          timeLimitValue={user.timeLimitValue}
          timeLimitUnit={user.timeLimitUnit}
          artistNotifyMode={user.artistNotifyMode}
          range={{ minHours: config.timeLimitMinHours, maxDays: config.timeLimitMaxDays }}
          emailAvailable={isEmailConfigured(config)}
        />
        <PushToggle />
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
