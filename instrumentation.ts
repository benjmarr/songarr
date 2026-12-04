export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startRequestTracking } = await import("./lib/requests/background");
    if (startRequestTracking()) console.info("Request tracking started");
  }
}
