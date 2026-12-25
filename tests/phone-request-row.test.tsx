// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { formatRelativeDay, PhoneRequestRow } from "@/components/requests/phone-request-row";

afterEach(() => cleanup());

describe("formatRelativeDay", () => {
  const now = new Date("2026-12-04T18:00:00");

  it("says today, yesterday, or how many days ago, by calendar day", () => {
    expect(formatRelativeDay("2026-12-04T01:00:00", now)).toBe("today");
    expect(formatRelativeDay("2026-12-03T23:30:00", now)).toBe("yesterday");
    expect(formatRelativeDay("2026-12-02T09:00:00", now)).toBe("2 days ago");
    expect(formatRelativeDay("2026-11-24T09:00:00", now)).toBe("10 days ago");
  });
});

describe("PhoneRequestRow", () => {
  it("shows the title, the subtitle and the friendly status", () => {
    render(<PhoneRequestRow title="Short n' Sweet" subtitle="Sabrina Carpenter · today" status="SUBMITTED" />);

    expect(screen.getByText("Short n' Sweet")).toBeDefined();
    expect(screen.getByText("Sabrina Carpenter · today")).toBeDefined();
    expect(screen.getByText("Downloading")).toBeDefined();
  });

  it("shows the failure reason for a failed request", () => {
    render(
      <PhoneRequestRow
        title="Short n' Sweet"
        subtitle="Sabrina Carpenter · today"
        status="FAILED"
        failureReason="Not found after 3 days"
      />
    );

    expect(screen.getByText("Not found after 3 days")).toBeDefined();
  });

  it("hides a stale failure reason once the request is no longer failed", () => {
    render(
      <PhoneRequestRow
        title="Short n' Sweet"
        subtitle="Sabrina Carpenter · today"
        status="COMPLETED"
        failureReason="Not found after 3 days"
      />
    );

    expect(screen.queryByText("Not found after 3 days")).toBeNull();
  });

  it("offers Try again on a failed request", () => {
    const onRetry = vi.fn();
    render(<PhoneRequestRow title="Pump" subtitle="Aerosmith · today" status="FAILED" onRetry={onRetry} />);

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("offers Try again only on failed requests", () => {
    render(<PhoneRequestRow title="Pump" subtitle="Aerosmith · today" status="SUBMITTED" onRetry={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("links a ready request to Jellyfin", () => {
    render(<PhoneRequestRow title="Pump" subtitle="Aerosmith · today" status="COMPLETED" jellyfinUrl="https://jf.example/web/#/search?query=Pump" />);
    expect(screen.getByRole("link", { name: "Open in Jellyfin" }).getAttribute("href")).toBe("https://jf.example/web/#/search?query=Pump");
  });

  it("shows no Jellyfin link until the request is ready", () => {
    render(<PhoneRequestRow title="Pump" subtitle="Aerosmith · today" status="SUBMITTED" jellyfinUrl="https://jf.example/web/#/search?query=Pump" />);
    expect(screen.queryByRole("link", { name: "Open in Jellyfin" })).toBeNull();
  });
});
