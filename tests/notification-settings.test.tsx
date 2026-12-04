// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const props = {
  email: "a@b.co",
  timeLimitValue: 3,
  timeLimitUnit: "DAYS" as const,
  artistNotifyMode: "FIRST_ALBUM" as const,
  range: { minHours: 6, maxDays: 30 },
  emailAvailable: false
};

describe("NotificationSettings", () => {
  it("shows saved values and submits the PUT body", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { ToastProvider } = await import("../components/ui/toast-provider");
    const { NotificationSettings } = await import("../components/account/notification-settings");
    render(<ToastProvider><NotificationSettings {...props} /></ToastProvider>);

    expect(screen.getByLabelText("Email for notifications")).toHaveProperty("value", "a@b.co");
    expect(screen.getByText("Email isn't set up on this server yet")).toBeTruthy();
    expect(screen.getByLabelText("Artist requests")).toHaveProperty("value", "FIRST_ALBUM");

    await userEvent.setup().click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/account/notifications");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({
      email: "a@b.co", timeLimitValue: 3, timeLimitUnit: "DAYS", artistNotifyMode: "FIRST_ALBUM"
    });
  });
});
