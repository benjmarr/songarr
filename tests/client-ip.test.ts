import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { clientIp } from "../lib/auth/request";

const request = (headers: Record<string, string>) => new NextRequest("http://localhost/api/auth/login", { headers });

describe("clientIp", () => {
  it("ignores the client-written first X-Forwarded-For entry and uses the one the proxy appended", () => {
    expect(clientIp(request({ "x-forwarded-for": "1.2.3.4, 203.0.113.10" }))).toBe("203.0.113.10");
  });

  it("prefers Cloudflare's CF-Connecting-IP", () => {
    expect(clientIp(request({ "cf-connecting-ip": "198.51.100.7", "x-forwarded-for": "1.2.3.4, 172.18.0.1" }))).toBe("198.51.100.7");
  });

  it("falls back to unknown without proxy headers", () => {
    expect(clientIp(request({}))).toBe("unknown");
  });
});
