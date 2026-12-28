// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PreviewButton } from "@/components/discover/preview-button";

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event("pause"));
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("PreviewButton", () => {
  it("plays and pauses a track's preview", async () => {
    render(<PreviewButton src="https://cdnt-preview.dzcdn.net/j.mp3" title="Janie's Got a Gun" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Play preview of Janie's Got a Gun" })));
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Pause preview of Janie's Got a Gun" })));
    expect(screen.getByRole("button", { name: "Play preview of Janie's Got a Gun" })).toBeTruthy();
  });

  it("stops the playing preview when another starts", async () => {
    render(
      <>
        <PreviewButton src="https://x/a.mp3" title="A" />
        <PreviewButton src="https://x/b.mp3" title="B" />
      </>
    );
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Play preview of A" })));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Play preview of B" })));
    expect(screen.getByRole("button", { name: "Play preview of A" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pause preview of B" })).toBeTruthy();
  });
});
