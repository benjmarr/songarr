import { afterEach, describe, expect, it, vi } from "vitest";
import { authenticateWithJellyfin, JellyfinClient } from "@/lib/jellyfin/client";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

afterEach(() => {
  fetchMock.mockReset();
});

const lastRequest = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
  return { url, headers: init.headers as Record<string, string> };
};

describe("Jellyfin client auth", () => {
  it("health check hits an authenticated endpoint with the standard Authorization header", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));

    await new JellyfinClient("http://jellyfin:8096/", "abc123").healthCheck();

    const { url, headers } = lastRequest();
    expect(url).toBe("http://jellyfin:8096/System/Info");
    expect(headers.Authorization).toMatch(/^MediaBrowser .*Token="abc123"$/);
    expect(headers).not.toHaveProperty("X-Emby-Token");
  });

  it("health check fails when Jellyfin rejects the API key", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 401 }));

    await expect(new JellyfinClient("http://jellyfin:8096", "bad").healthCheck()).rejects.toThrow(
      "Jellyfin API error (401)"
    );
  });

  it("login sends client info in the standard Authorization header without a token", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ User: { Id: "u1", Name: "ben", Policy: { IsAdministrator: true } } }), {
        status: 200
      })
    );

    await authenticateWithJellyfin("http://jellyfin:8096", "ben", "pw");

    const { url, headers } = lastRequest();
    expect(url).toBe("http://jellyfin:8096/Users/AuthenticateByName");
    expect(headers.Authorization).toMatch(/^MediaBrowser Client="Songarr"/);
    expect(headers.Authorization).not.toContain("Token=");
    expect(headers).not.toHaveProperty("X-Emby-Authorization");
  });
});

describe("Jellyfin client time limit", () => {
  // A hung Jellyfin must not leave the sign-in button spinning for minutes
  it.each([
    ["sign-in", () => authenticateWithJellyfin("http://jellyfin:8096", "ann", "pw")],
    ["health check", () => new JellyfinClient("http://jellyfin:8096", "abc123").healthCheck()]
  ])("gives up on a %s that never answers", async (_name, call) => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    await call().catch(() => undefined);
    const init = fetchMock.mock.calls.at(-1)?.[1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});
