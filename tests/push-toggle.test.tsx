// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const env = (o: { ua?: string; standalone?: boolean; permission?: string; sub?: unknown; postOk?: boolean; noPush?: boolean } = {}) => {
  const subscription = { endpoint: "https://e/1", toJSON: () => ({ endpoint: "https://e/1", keys: { p256dh: "p", auth: "a" } }), unsubscribe: vi.fn(async () => true) };
  const subscribe = vi.fn(async () => subscription);
  const registration = { pushManager: { getSubscription: vi.fn(async () => o.sub ?? null), subscribe } };
  const register = vi.fn(async () => registration);
  Object.defineProperty(navigator, "userAgent", { value: o.ua ?? "Chrome", configurable: true });
  Object.defineProperty(navigator, "serviceWorker", {
    value: { register, getRegistration: vi.fn(async () => (o.sub ? registration : undefined)), ready: Promise.resolve(registration) },
    configurable: true
  });
  if (!o.noPush) {
    vi.stubGlobal("PushManager", function PushManager() {});
    vi.stubGlobal("Notification", { permission: o.permission ?? "default", requestPermission: vi.fn(async () => "granted") });
  }
  vi.stubGlobal("matchMedia", () => ({ matches: o.standalone ?? false }));
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
    init?.method === "POST" && o.postOk === false
      ? new Response("{}", { status: 500 })
      : new Response(JSON.stringify(url.includes("push") ? { publicKey: "AQAB" } : {}), { status: 200 })
  );
  vi.stubGlobal("fetch", fetchMock);
  return { register, subscribe, fetchMock, subscription };
};

const load = async () => {
  const { ToastProvider } = await import("../components/ui/toast-provider");
  const { PushToggle } = await import("../components/account/push-toggle");
  render(<ToastProvider><PushToggle /></ToastProvider>);
};

describe("PushToggle", () => {
  it("asks iPhone users to add to Home Screen first", async () => {
    env({ ua: IPHONE, noPush: true });
    await load();
    expect(await screen.findByText(/Add Songarr to your Home Screen first/)).toBeTruthy();
  });
  it("explains blocked notifications", async () => {
    env({ permission: "denied" });
    await load();
    expect(await screen.findByText("Notifications are blocked for Songarr in this browser's settings.")).toBeTruthy();
  });
  it("registers, subscribes and POSTs on click", async () => {
    const e = env();
    await load();
    await userEvent.setup().click(await screen.findByRole("button", { name: "Turn on phone notifications" }));
    await waitFor(() => expect(e.subscribe).toHaveBeenCalled());
    expect(e.register).toHaveBeenCalledWith("/sw.js", { scope: "/" });
    const post = e.fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "POST");
    expect(JSON.parse((post![1] as RequestInit).body as string)).toEqual({ endpoint: "https://e/1", keys: { p256dh: "p", auth: "a" } });
    expect(await screen.findByText("Notifications are on for this device")).toBeTruthy();
  });
  it("re-registers an existing subscription with the server and shows on", async () => {
    const sub = { endpoint: "https://e/1", toJSON: () => ({ endpoint: "https://e/1", keys: { p256dh: "p", auth: "a" } }), unsubscribe: vi.fn() };
    const e = env({ sub });
    await load();
    expect(await screen.findByText("Notifications are on for this device")).toBeTruthy();
    const post = e.fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "POST");
    expect(JSON.parse((post![1] as RequestInit).body as string)).toEqual({ endpoint: "https://e/1", keys: { p256dh: "p", auth: "a" } });
  });
  it("shows off when the server rejects the existing subscription", async () => {
    const sub = { endpoint: "https://e/1", toJSON: () => ({ endpoint: "https://e/1", keys: { p256dh: "p", auth: "a" } }), unsubscribe: vi.fn() };
    env({ sub, postOk: false });
    await load();
    expect(await screen.findByRole("button", { name: "Turn on phone notifications" })).toBeTruthy();
  });
  it("unsubscribes when the POST fails after subscribing", async () => {
    const e = env({ postOk: false });
    await load();
    await userEvent.setup().click(await screen.findByRole("button", { name: "Turn on phone notifications" }));
    await waitFor(() => expect(e.subscription.unsubscribe).toHaveBeenCalled());
    expect(screen.queryByText("Notifications are on for this device")).toBeNull();
  });
});
