import { describe, expect, it } from "vitest";
import { markRequested } from "@/lib/discover/mark-requested";

const releases = [
  { title: "Hot Pink", foreignAlbumId: "a1", isTracked: false },
  { title: "Planet Her", foreignAlbumId: "a2", isTracked: false },
  { title: "Untitled", isTracked: false }
];

describe("markRequested", () => {
  it("marks only the requested release as tracked, matching by id", () => {
    const next = markRequested(releases, { title: "Hot Pink", foreignAlbumId: "a1" });

    expect(next.map((r) => r.isTracked)).toEqual([true, false, false]);
    expect(releases[0].isTracked).toBe(false);
  });

  it("falls back to the title when the release has no id", () => {
    const next = markRequested(releases, { title: "Untitled" });

    expect(next.map((r) => r.isTracked)).toEqual([false, false, true]);
  });
});
