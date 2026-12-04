// @vitest-environment jsdom

import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { Route } from "next";

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { children: ReactNode; href: string }) => (
    <a href={href} {...props}>{children}</a>
  )
}));
vi.mock("@/components/ui/cover-image", () => ({
  CoverImage: ({ alt }: { alt: string }) => <span role="img" aria-label={alt} />
}));

const { PhoneHome } = await import("@/components/discover/phone-home");

afterEach(() => cleanup());

const request = {
  id: "r1",
  requestType: "ALBUM" as const,
  artistName: "Sabrina Carpenter",
  albumTitle: "Short n' Sweet",
  status: "SUBMITTED" as const,
  createdAt: new Date().toISOString()
};
const fresh = [{ key: "1", title: "Brat", artistName: "Charli xcx", href: "/discover/a/b" as Route, image: "/x.jpg" }];

describe("PhoneHome", () => {
  it("lists the user's on-the-way requests with a link to all of them", () => {
    render(<PhoneHome onTheWay={[request]} fresh={fresh} />);

    const section = screen.getByRole("region", { name: "Your requests" });
    expect(within(section).getByText("Short n' Sweet")).toBeDefined();
    expect(within(section).getByText("Downloading")).toBeDefined();
    expect(within(section).getByRole("link", { name: "See all" }).getAttribute("href")).toBe("/requests");
  });

  it("hides Your requests when nothing is on the way, and still shows new library albums", () => {
    render(<PhoneHome onTheWay={[]} fresh={fresh} />);

    expect(screen.queryByRole("region", { name: "Your requests" })).toBeNull();
    const shelf = screen.getByRole("region", { name: "New in the library" });
    expect(within(shelf).getByRole("link", { name: /Brat/ }).getAttribute("href")).toBe("/discover/a/b");
  });

  it("renders nothing when there is nothing to show", () => {
    const { container } = render(<PhoneHome onTheWay={[]} fresh={[]} />);

    expect(container.textContent).toBe("");
  });
});
