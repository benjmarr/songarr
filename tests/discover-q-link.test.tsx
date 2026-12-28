// @vitest-environment jsdom

import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { children: ReactNode; href: string }) => (
    <a href={href} {...props}>{children}</a>
  )
}));
const searchParams = new URLSearchParams("q=garbage");
vi.mock("next/navigation", () => ({
  usePathname: () => "/discover",
  useSearchParams: () => searchParams
}));
vi.mock("@/components/ui/toast-provider", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() })
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const homeData = { freshPickCount: 0, queuedRequestCount: 0, readyToPlayCount: 0, freshThisWeek: [], newFromLibrary: [], libraryStatus: "connected" as const };

describe("Discover opened with ?q=", () => {
  it("runs the search, as similar-artist cards and the welcome tour expect", async () => {
    const body = new TextEncoder().encode(
      `${JSON.stringify({ artists: [], albums: [{ title: "Version 2.0", artistName: "Garbage", foreignAlbumId: "v2", releaseGroup: "album" }], singles: [] })}\n`
    );
    const fetchMock = vi.fn(async (url: string) =>
      String(url).includes("/api/search/artists")
        ? new Response(new ReadableStream({ start: (c) => { c.enqueue(body); c.close(); } }), { status: 200 })
        : new Response("{}", { status: 404 })
    );
    vi.stubGlobal("fetch", fetchMock);

    const { DiscoverClient } = await import("@/components/discover-client");
    render(<DiscoverClient homeData={homeData} onTheWay={[]} />);

    expect((await screen.findAllByText("Version 2.0")).length).toBeGreaterThan(0);
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("/api/search/artists?q=garbage"))).toHaveLength(1);
  });
});
