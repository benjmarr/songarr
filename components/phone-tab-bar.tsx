"use client";

import type { Route } from "next";
import type { ComponentType, SVGProps } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconList, IconSearch, IconUser } from "@/components/ui/icons";

type Tab = {
  href: Route;
  label: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
  isActive: (pathname: string) => boolean;
};

const TABS: Tab[] = [
  { href: "/discover", label: "Search", Icon: IconSearch, isActive: (path) => path === "/discover" || path.startsWith("/discover/") },
  { href: "/requests", label: "Requests", Icon: IconList, isActive: (path) => path === "/requests" },
  { href: "/account", label: "Account", Icon: IconUser, isActive: (path) => path === "/account" }
];

// Phone navigation: replaces the header menu below md, under the thumb on every page
export function PhoneTabBar() {
  const pathname = usePathname() ?? "";

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 flex h-[var(--phone-tabbar-h)] items-start justify-around border-t border-[var(--edge)] bg-[var(--header-bg)] pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
    >
      {TABS.map(({ href, label, Icon, isActive }) => {
        const active = isActive(pathname);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex min-h-14 min-w-20 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              active ? "text-accent" : "text-muted"
            }`}
          >
            <Icon className="h-5 w-5" aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
