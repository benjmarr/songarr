// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ alt, src }: { alt?: string; src: string }) => <img alt={alt} src={src} />
}));

// Stable object: the form's load effect depends on the toast instance
const toast = { error: vi.fn(), success: vi.fn() };
vi.mock("@/components/ui/toast-provider", () => ({ useToast: () => toast }));

const config = {
  appUrl: null,
  jellyfinUrl: "http://jellyfin:8096",
  jellyfinApiKey: "********",
  lidarrUrl: "http://lidarr:8686",
  lidarrApiKey: "********",
  lidarrRootFolder: null,
  lidarrQualityProfileId: null,
  lidarrMetadataProfileId: null,
  lidarrMonitorMode: "all",
  requestAutoApprove: true,
  debugMode: false
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const mockServer = (results: { jellyfin: Response; lidarr: Response }, overrides: Record<string, unknown> = {}) => {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (!init?.method) return json({ config: { ...config, ...overrides }, canManagePassword: false });
    const body = JSON.parse(String(init.body)) as { testJellyfin?: boolean; testLidarr?: boolean };
    return body.testJellyfin ? results.jellyfin : results.lidarr;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("AdminSettingsForm connection marks", () => {
  it("checks saved connections on load and shows a tick or a cross with the error", async () => {
    const fetchMock = mockServer({
      jellyfin: json({ ok: true }),
      lidarr: json({ error: "Lidarr API error (401)" }, 401)
    });
    const { AdminSettingsForm } = await import("../components/admin-settings-form");

    render(<AdminSettingsForm />);

    expect(await screen.findByRole("img", { name: "Jellyfin connected" })).toBeDefined();
    expect(await screen.findByRole("img", { name: "Lidarr connection failed: Lidarr API error (401)" })).toBeDefined();
    // The load check sends only the test flag, so it never saves anything
    const testBodies = fetchMock.mock.calls.filter(([, init]) => init?.method === "PUT").map(([, init]) => init?.body);
    expect(testBodies.sort()).toEqual([JSON.stringify({ testJellyfin: true }), JSON.stringify({ testLidarr: true })]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("shows a yellow ? while untested: during the load check and after an edit", async () => {
    mockServer({ jellyfin: json({ ok: true }), lidarr: json({ ok: true }) });
    const { AdminSettingsForm } = await import("../components/admin-settings-form");

    render(<AdminSettingsForm />);
    expect(screen.queryByRole("img", { name: "Jellyfin connected" })).toBeNull();
    await screen.findByRole("img", { name: "Jellyfin connected" });

    fireEvent.change(screen.getByLabelText("API Key", { selector: "#jellyfin-api-key" }), {
      target: { value: "new-key" }
    });

    expect(screen.queryByRole("img", { name: "Jellyfin connected" })).toBeNull();
    expect(screen.getByRole("img", { name: "Jellyfin connection not tested" })).toBeDefined();
    expect(screen.getByRole("img", { name: "Lidarr connected" })).toBeDefined();

    // With the key emptied there is nothing to test, so no mark at all
    fireEvent.change(screen.getByLabelText("API Key", { selector: "#jellyfin-api-key" }), {
      target: { value: "" }
    });
    expect(screen.queryByRole("img", { name: /^Jellyfin/ })).toBeNull();
  });

  it("does not check a service that is not configured", async () => {
    const fetchMock = mockServer(
      { jellyfin: json({ ok: true }), lidarr: json({ ok: true }) },
      { jellyfinUrl: null, jellyfinApiKey: null }
    );
    const { AdminSettingsForm } = await import("../components/admin-settings-form");

    render(<AdminSettingsForm />);
    await screen.findByRole("img", { name: "Lidarr connected" });

    expect(screen.queryByRole("img", { name: /^Jellyfin/ })).toBeNull();
    expect(fetchMock.mock.calls.some(([, init]) => String(init?.body).includes("testJellyfin"))).toBe(false);
  });
});

describe("AdminSettingsForm email and time limits", () => {
  it("shows the SMTP and range values and submits them", async () => {
    const fetchMock = mockServer(
      { jellyfin: json({ ok: true }), lidarr: json({ ok: true }) },
      { smtpHost: "smtp.test", smtpPort: 587, smtpUsername: "u", smtpPassword: "********", smtpFrom: "a@b.co", timeLimitMinHours: 6, timeLimitMaxDays: 30 }
    );
    const { AdminSettingsForm } = await import("../components/admin-settings-form");
    render(<AdminSettingsForm />);

    expect((await screen.findByLabelText("Mail server") as HTMLInputElement).value).toBe("smtp.test");
    expect((screen.getByLabelText("Port") as HTMLInputElement).value).toBe("587");
    expect((screen.getByLabelText("From address") as HTMLInputElement).value).toBe("a@b.co");
    expect((screen.getByLabelText("Minimum (hours)") as HTMLInputElement).value).toBe("6");
    fireEvent.change(screen.getByLabelText("Maximum (days)"), { target: { value: "14" } });

    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await vi.waitFor(() => {
      const saved = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT" && String(init.body).includes("appUrl"));
      expect(JSON.parse(String(saved?.[1]?.body))).toMatchObject({
        smtpHost: "smtp.test", smtpPort: 587, smtpPassword: "********", smtpFrom: "a@b.co", timeLimitMinHours: 6, timeLimitMaxDays: 14
      });
    });
  });

  it("shows the default request limit and submits it", async () => {
    const fetchMock = mockServer({ jellyfin: json({ ok: true }), lidarr: json({ ok: true }) }, { defaultRequestLimit: 15 });
    const { AdminSettingsForm } = await import("../components/admin-settings-form");
    render(<AdminSettingsForm />);

    const input = (await screen.findByLabelText("Requests per person per week")) as HTMLInputElement;
    expect(input.value).toBe("15");
    fireEvent.change(input, { target: { value: "20" } });

    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await vi.waitFor(() => {
      const saved = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT" && String(init.body).includes("appUrl"));
      expect(JSON.parse(String(saved?.[1]?.body)).defaultRequestLimit).toBe(20);
    });
  });

  it("sends a test email with the form values and toasts the result", async () => {
    const fetchMock = mockServer({ jellyfin: json({ ok: true }), lidarr: json({ ok: true }) }, { smtpHost: "smtp.test", smtpPort: 587, smtpFrom: "a@b.co" });
    const { AdminSettingsForm } = await import("../components/admin-settings-form");
    render(<AdminSettingsForm />);
    await screen.findByLabelText("Mail server");
    fetchMock.mockImplementationOnce(async () => json({ ok: true }));
    fireEvent.click(screen.getByRole("button", { name: "Send test email" }));
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalled());
    const call = fetchMock.mock.calls.find(([, init]) => String(init?.body).includes("testEmail"));
    expect(JSON.parse(String(call?.[1]?.body)).testEmail).toBe(true);
  });
});
