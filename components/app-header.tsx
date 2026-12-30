"use client";

import type { Route } from "next";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogoutButton } from "@/components/ui/logout-button";

type User = {
  username: string;
  role: "ADMIN" | "USER";
};

type Props = {
  user: User | null;
};

type NavItem = {
  href: Route;
  label: string;
};

const baseNavItems: NavItem[] = [
  { href: "/discover", label: "Discover" },
  { href: "/requests", label: "Requests" }
];

const adminNavItems: NavItem[] = [
  { href: "/admin/requests", label: "Manage Requests" },
  { href: "/admin/settings", label: "Settings" },
  { href: "/admin/people", label: "People" }
];

export function AppHeader({ user }: Props) {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const navItems = user?.role === "ADMIN" ? [...baseNavItems, ...adminNavItems] : baseNavItems;

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY >= 80);
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Active nav link helper
  const isActive = (href: string) => {
    if (href === "/discover") return pathname === "/discover" || pathname.startsWith("/discover/");
    if (href === "/requests") return pathname === "/requests";
    if (href === "/admin/requests") return pathname === "/admin/requests";
    if (href === "/admin/settings") return pathname === "/admin/settings";
    if (href === "/admin/people") return pathname === "/admin/people";
    return pathname === href;
  };

  return (
    <header
      className={`relative z-30 border-b md:sticky md:top-0 border-[var(--edge)] bg-[var(--header-bg)] backdrop-blur-xl transition-all duration-300 ${
        scrolled ? "py-2" : "py-4"
      }`}
    >
      <div className="mx-auto flex w-full max-w-[min(1600px,calc(100vw-1.5rem))] flex-wrap items-center gap-3 px-4 sm:max-w-[min(1720px,calc(100vw-3rem))] sm:px-6">
        <Link
          className="flex shrink-0 items-center gap-2 rounded-lg font-brand text-2xl font-semibold tracking-tight text-accent transition-colors hover:text-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          href="/discover"
        >
          <Image src="/brands/songarr.png" alt="" aria-hidden width={34} height={34} priority unoptimized />
          Songarr
        </Link>

        {user ? (
          <>
            <nav
              className="hidden min-w-0 flex-1 flex-wrap items-center gap-1.5 text-sm md:flex"
              aria-label="Main navigation"
            >
              {navItems.map(({ href, label }) => (
                <Link
                  key={href}
                  href={href}
                  aria-current={isActive(href) ? "page" : undefined}
                  className={`rounded-lg px-3 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    isActive(href)
                      ? "bg-accent/10 text-accent"
                      : "text-muted hover:text-text hover:bg-[var(--hover-bg)]"
                  }`}
                >
                  {label}
                </Link>
              ))}
            </nav>

            <div className="ml-auto hidden min-w-0 items-center gap-3 text-sm text-muted md:flex">
              <Link
                href="/account"
                aria-label={`Account settings for ${user.username}`}
                aria-current={isActive("/account") ? "page" : undefined}
                className="inline-flex min-h-8 max-w-[34vw] items-center truncate rounded-lg border border-[var(--edge)] bg-panel/50 px-2.5 py-1 text-sm text-muted transition-colors hover:text-text hover:bg-[var(--hover-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:max-w-48 md:max-w-56"
                title="Account and notification settings"
              >
                {user.username}
              </Link>
              <LogoutButton />
            </div>

          </>
        ) : null}
      </div>
    </header>
  );
}
