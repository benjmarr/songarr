import { describe, expect, it, vi } from "vitest";

const lookupMock = vi.hoisted(() => vi.fn());
vi.mock("node:dns/promises", () => ({ lookup: lookupMock }));

import { resolveToUnsafeAddress } from "@/lib/http/ssrf";

describe("resolveToUnsafeAddress", () => {
  it("flags a literal private IP without a DNS lookup", async () => {
    expect(await resolveToUnsafeAddress("192.168.1.10")).toBe("192.168.1.10");
    expect(lookupMock).not.toHaveBeenCalled();
  });

  it("returns null for a literal public IP", async () => {
    expect(await resolveToUnsafeAddress("8.8.8.8")).toBeNull();
  });

  it("flags a hostname that resolves to a private address", async () => {
    lookupMock.mockResolvedValue([{ address: "10.1.2.3", family: 4 }]);
    expect(await resolveToUnsafeAddress("sneaky.example")).toBe("10.1.2.3");
  });

  it("returns null when every resolved address is public", async () => {
    lookupMock.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    expect(await resolveToUnsafeAddress("example.com")).toBeNull();
  });
});
