// @vitest-environment jsdom

import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Route } from "next";

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { children: ReactNode; href: string }) => (
    <a href={href} {...props}>{children}</a>
  )
}));
vi.mock("@/components/ui/cover-image", () => ({
  CoverImage: ({ alt }: { alt: string }) => <span role="img" aria-label={alt} />
}));

const { ReleaseCard } = await import("@/components/discover/release-card");
const { IconCheck, IconDownload } = await import("@/components/ui/icons");

afterEach(() => cleanup());

const hotPink = { title: "Hot Pink", artistName: "Doja Cat", releaseDate: "2019-11-07" };
const renderCard = (release: Parameters<typeof ReleaseCard>[0]["release"], submitting = false, onRequest = vi.fn()) => {
  render(
    <ReleaseCard release={release} kind="album" href={"/discover/a/b" as Route} image="/x.jpg" submitting={submitting} onRequest={onRequest} animationDelayMs={0} />
  );
  return onRequest;
};

// The phone pill and the desktop cover icon are two controls for one action; only one is displayed at a time
const requestButtons = (title: string) => screen.getAllByRole("button", { name: `Request ${title}` });

describe("ReleaseCard", () => {
  it("offers Request when the release is missing, and requests it once per tap", async () => {
    const onRequest = renderCard(hotPink);

    const buttons = requestButtons("Hot Pink");
    expect(buttons).toHaveLength(2);
    buttons.forEach((button) => expect((button as HTMLButtonElement).disabled).toBe(false));

    await userEvent.setup().click(buttons[0]);
    expect(onRequest).toHaveBeenCalledTimes(1);
  });

  it("disables Request for a release Lidarr already monitors", () => {
    renderCard({ ...hotPink, isTracked: true });

    requestButtons("Hot Pink").forEach((button) => expect((button as HTMLButtonElement).disabled).toBe(true));
  });

  it("swaps the desktop cover's download arrow for a check once requested", () => {
    const check = render(<IconCheck className="h-4 w-4" />).container.innerHTML;
    const download = render(<IconDownload className="h-4 w-4" />).container.innerHTML;
    cleanup();
    renderCard({ ...hotPink, isTracked: true });

    const desktopButton = requestButtons("Hot Pink").find((button) => button.className.includes("quick-icon"))!;
    expect(desktopButton.innerHTML).toContain(check);
    expect(desktopButton.innerHTML).not.toContain(download);
  });

  it("shows Have it instead of Request when the files are there", () => {
    renderCard({ ...hotPink, hasFiles: true });

    expect(screen.queryAllByRole("button", { name: "Request Hot Pink" })).toHaveLength(0);
    expect(screen.getByText(/Have it/)).toBeDefined();
  });

  it("shows a spinner and blocks a second request while one is sending", () => {
    renderCard(hotPink, true);

    requestButtons("Hot Pink").forEach((button) => {
      expect((button as HTMLButtonElement).disabled).toBe(true);
      expect(button.querySelector(".animate-spin")).not.toBeNull();
    });
  });

  it("keeps Request available for a long title with a matched song", () => {
    renderCard({ title: "The Rise and Fall of a Midwest Princess", artistName: "Chappell Roan", matchedSong: "Pink Pony Club" });

    expect(screen.getAllByText("The Rise and Fall of a Midwest Princess").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Pink Pony Club/).length).toBeGreaterThan(0);
    expect(requestButtons("The Rise and Fall of a Midwest Princess")).toHaveLength(2);
  });
});
