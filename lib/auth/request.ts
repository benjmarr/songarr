import { NextRequest } from "next/server";

// The first X-Forwarded-For entry is whatever the client sent; proxies (Caddy, Cloudflare) append the
// real address at the end. Through the tunnel, Cloudflare overwrites CF-Connecting-IP itself.
// shortcut: a client on the LAN talking to the app port directly can still set these headers; fine for a home network
export const clientIp = (req: Pick<NextRequest, "headers">): string => {
  const cloudflare = req.headers.get("cf-connecting-ip")?.trim();
  if (cloudflare) return cloudflare;

  const forwarded = req.headers.get("x-forwarded-for");
  return forwarded?.split(",").at(-1)?.trim() || "unknown";
};
