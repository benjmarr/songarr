// @vitest-environment jsdom

import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { children: ReactNode; href: string }) => (
    <a href={href} {...props}>{children}</a>
  )
}));
const searchParams = new URLSearchParams(); // one object, like Next's: a new one per render re-runs the URL sync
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

const line = (title: string) =>
  new TextEncoder().encode(
    `${JSON.stringify({ artists: [], albums: [{ title, artistName: "Someone", foreignAlbumId: title, releaseGroup: "album" }], singles: [] })}\n`
  );

// A streamed search response the test feeds by hand
const controlledStream = () => {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => { controller = c; } });
  return { response: { ok: true, body }, send: (name: string) => controller.enqueue(line(name)), end: () => controller.close() };
};

const homeData = { freshPickCount: 0, queuedRequestCount: 0, readyToPlayCount: 0, freshThisWeek: [], newFromLibrary: [], libraryStatus: "connected" as const };

const search = async (term: string) => {
  const box = screen.getAllByPlaceholderText(/Search artists/)[0];
  fireEvent.change(box, { target: { value: term } });
  await act(async () => {
    fireEvent.submit(box.closest("form")!);
  });
};

describe("Discover search streaming", () => {
  it("ignores late stages of a search that a newer search replaced", async () => {
    const first = controlledStream();
    const second = controlledStream();
    const searches = [first.response, second.response];
    // The home page's Similar artists row fetches too; it isn't part of this test
    const fetchMock = vi.fn(async (url: string) => (String(url).includes("/api/discover/similar") ? { ok: false, body: null } : searches.shift()));
    vi.stubGlobal("fetch", fetchMock);

    const { DiscoverClient } = await import("@/components/discover-client");
    render(<DiscoverClient homeData={homeData} onTheWay={[]} />);

    await search("goldfrapp");
    await act(async () => first.send("Felt Mountain"));
    expect((await screen.findAllByText("Felt Mountain")).length).toBeGreaterThan(0);

    await search("aphex twin");
    await act(async () => {
      second.send("Syro");
      second.end();
    });
    expect((await screen.findAllByText("Syro")).length).toBeGreaterThan(0);

    // The first search's Deezer stage turns up after the user moved on
    await act(async () => {
      first.send("Supernature");
      first.end();
    });

    expect(screen.queryAllByText("Supernature")).toHaveLength(0);
    expect(screen.getAllByText("Syro").length).toBeGreaterThan(0);
  });
});
