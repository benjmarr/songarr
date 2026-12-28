// @vitest-environment jsdom

import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { children: ReactNode; href: string }) => (
    <a href={href} {...props}>{children}</a>
  )
}));

import { SimilarArtists } from "@/components/discover/similar-artists";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// A response whose lines arrive when the test says so
const streamed = () => {
  let push!: (line: unknown) => void;
  let end!: () => void;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      push = (line) => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`));
      end = () => controller.close();
    }
  });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status: 200 })));
  return { push: (line: unknown) => push(line), end: () => end() };
};

describe("SimilarArtists", () => {
  it("shows names straight away and makes each card tappable once Lidarr finds it", async () => {
    const stream = streamed();
    render(<SimilarArtists from="/discover" />);
    stream.push({ title: "Similar to what you've requested", artists: [{ name: "Radiohead", image: "/img/r" }, { name: "Garbage" }] });

    expect(await screen.findByText("Similar to what you've requested")).toBeTruthy();
    expect(screen.getByText("Radiohead").closest("a")).toBeNull();

    stream.push({ name: "Radiohead", foreignArtistId: "mb-r" });
    stream.push({ name: "Garbage", foreignArtistId: null });
    stream.end();

    await vi.waitFor(() => expect(screen.getByText("Radiohead").closest("a")?.getAttribute("href")).toBe(
      "/discover/mb-r?artistName=Radiohead&from=%2Fdiscover"
    ));
    expect(screen.getByText("Garbage").closest("a")?.getAttribute("href")).toBe("/discover?q=Garbage");
  });

  it("shows nothing when there are no picks", async () => {
    const stream = streamed();
    const { container } = render(<SimilarArtists from="/discover" />);
    stream.push({ title: "Popular right now", artists: [] });
    stream.end();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(container.textContent).toBe("");
  });

  it("shows nothing when loading fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 429 })));
    const { container } = render(<SimilarArtists from="/discover" />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(container.textContent).toBe("");
  });
});
