import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runRequestTracking = vi.fn();
const isAppInitialized = vi.fn();
vi.mock("@/lib/requests/service", () => ({ runRequestTracking: (...a: unknown[]) => runRequestTracking(...a) }));
vi.mock("@/lib/app-state", () => ({ isAppInitialized: () => isAppInitialized() }));

import { startRequestTracking } from "@/lib/requests/background";

describe("startRequestTracking", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    delete (globalThis as { __songarrRequestTracking?: unknown }).__songarrRequestTracking;
    runRequestTracking.mockReset().mockResolvedValue(undefined);
    isAppInitialized.mockReset().mockResolvedValue(true);
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("starts once and runs after the first delay", async () => {
    expect(startRequestTracking({ intervalMs: 1000, firstRunDelayMs: 10 })).toBe(true);
    expect(startRequestTracking()).toBe(false);
    await vi.advanceTimersByTimeAsync(10);
    expect(runRequestTracking).toHaveBeenCalledTimes(1);
  });

  it("skips a tick while the previous run is pending", async () => {
    runRequestTracking.mockReturnValue(new Promise(() => {}));
    startRequestTracking({ intervalMs: 100, firstRunDelayMs: 10 });
    await vi.advanceTimersByTimeAsync(350);
    expect(runRequestTracking).toHaveBeenCalledTimes(1);
  });

  it("keeps ticking after a rejected run", async () => {
    runRequestTracking.mockRejectedValue(new Error("boom"));
    startRequestTracking({ intervalMs: 100, firstRunDelayMs: 10 });
    await vi.advanceTimersByTimeAsync(220);
    expect(runRequestTracking.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(console.error).toHaveBeenCalledTimes(1); // same message logged once
  });

  it("does nothing before the app is initialized", async () => {
    isAppInitialized.mockResolvedValue(false);
    startRequestTracking({ intervalMs: 100, firstRunDelayMs: 10 });
    await vi.advanceTimersByTimeAsync(250);
    expect(runRequestTracking).not.toHaveBeenCalled();
  });
});
