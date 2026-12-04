// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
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
});
