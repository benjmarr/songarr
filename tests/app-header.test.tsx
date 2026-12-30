// @vitest-environment jsdom

import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

const usePathname = vi.fn();

vi.mock("next/image", () => ({
  default: ({
    alt,
    priority: _priority,
    src,
    unoptimized: _unoptimized,
    ...props
  }: {
    alt?: string;
    priority?: boolean;
    src: string;
    unoptimized?: boolean;
  }) => {
    void _priority;
    void _unoptimized;
    // Rendering a plain img keeps the Next.js image mock deterministic in jsdom.
    // eslint-disable-next-line @next/next/no-img-element
    return <img alt={alt} src={src} {...props} />;
  }
}));

vi.mock("next/link", () => ({
  default: ({ children, href, onClick, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    children: ReactNode;
    href: string;
  }) => (
    <a
      href={href}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        event.preventDefault();
        onClick?.(event);
      }}
      {...props}
    >
      {children}
    </a>
  )
}));

vi.mock("next/navigation", () => ({
  usePathname
}));

vi.mock("@/components/ui/logout-button", () => ({
  LogoutButton: () => <button type="button">Logout</button>
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AppHeader", () => {
  it("keeps the logo and desktop navigation, and leaves phone navigation to the tab bar", async () => {
    usePathname.mockReturnValue("/discover");
    const { AppHeader } = await import("../components/app-header");

    const { container } = render(<AppHeader user={{ username: "very-long-admin-username", role: "ADMIN" }} />);

    screen.getByRole("link", { name: "Songarr" });
    expect(container.querySelector('a[href="/discover"] img[src="/brands/songarr.png"]')).not.toBeNull();

    const mainNavigation = screen.getByRole("navigation", { name: "Main navigation" });
    expect(within(mainNavigation).getByRole("link", { name: "Discover" }).getAttribute("aria-current")).toBe("page");
    expect(within(mainNavigation).getByRole("link", { name: "Manage Requests" })).toBeDefined();

    expect(screen.queryByRole("button", { name: /navigation menu/i })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Mobile navigation" })).toBeNull();
  });

  it("links the username to the Account page, where notification settings live", async () => {
    usePathname.mockReturnValue("/account");
    const { AppHeader } = await import("../components/app-header");

    render(<AppHeader user={{ username: "benj", role: "USER" }} />);

    const account = screen.getByRole("link", { name: "Account settings for benj" });
    expect(account.getAttribute("href")).toBe("/account");
    expect(account.getAttribute("aria-current")).toBe("page");
  });

  it("links admins, and only admins, to the People page", async () => {
    usePathname.mockReturnValue("/admin/people");
    const { AppHeader } = await import("../components/app-header");

    render(<AppHeader user={{ username: "benj", role: "ADMIN" }} />);
    const people = screen.getByRole("link", { name: "People" });
    expect(people.getAttribute("href")).toBe("/admin/people");
    expect(people.getAttribute("aria-current")).toBe("page");

    cleanup();
    render(<AppHeader user={{ username: "benj", role: "USER" }} />);
    expect(screen.queryByRole("link", { name: "People" })).toBeNull();
  });
});
