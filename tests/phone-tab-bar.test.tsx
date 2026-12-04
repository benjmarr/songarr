// @vitest-environment jsdom

import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

const usePathname = vi.fn();

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { children: ReactNode; href: string }) => (
    <a href={href} {...props}>{children}</a>
  )
}));

vi.mock("next/navigation", () => ({ usePathname }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const renderAt = async (pathname: string) => {
  usePathname.mockReturnValue(pathname);
  const { PhoneTabBar } = await import("@/components/phone-tab-bar");
  render(<PhoneTabBar />);
  return within(screen.getByRole("navigation", { name: "Primary" }));
};

describe("PhoneTabBar", () => {
  it("links Search, Requests and Account, marking Search active on discover sub-pages", async () => {
    const nav = await renderAt("/discover/abc");

    expect(nav.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Search", "/discover"],
      ["Requests", "/requests"],
      ["Account", "/account"]
    ]);
    expect(nav.getByRole("link", { name: "Search" }).getAttribute("aria-current")).toBe("page");
    expect(nav.getByRole("link", { name: "Requests" }).getAttribute("aria-current")).toBeNull();
    expect(nav.getByRole("link", { name: "Account" }).getAttribute("aria-current")).toBeNull();
  });

  it("marks only Requests active on /requests", async () => {
    const nav = await renderAt("/requests");

    expect(nav.getByRole("link", { name: "Requests" }).getAttribute("aria-current")).toBe("page");
    expect(nav.getByRole("link", { name: "Search" }).getAttribute("aria-current")).toBeNull();
    expect(nav.getByRole("link", { name: "Account" }).getAttribute("aria-current")).toBeNull();
  });
});
