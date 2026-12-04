import { isAppInitialized } from "@/lib/app-state";
import { runRequestTracking } from "@/lib/requests/service";

const globalState = globalThis as { __songarrRequestTracking?: boolean };

export const startRequestTracking = (
  options: { intervalMs?: number; firstRunDelayMs?: number } = {}
): boolean => {
  if (globalState.__songarrRequestTracking) return false;
  globalState.__songarrRequestTracking = true;

  const { intervalMs = 5 * 60_000, firstRunDelayMs = 30_000 } = options;
  let running = false;
  let lastError: string | null = null; // dedupe so an unconfigured Lidarr doesn't log every tick

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      if (!(await isAppInitialized())) return;
      await runRequestTracking();
      lastError = null;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== lastError) console.error("Request tracking failed", error);
      lastError = message;
    } finally {
      running = false;
    }
  };

  setTimeout(() => {
    void tick();
    setInterval(() => void tick(), intervalMs).unref?.();
  }, firstRunDelayMs).unref?.();
  return true;
};
