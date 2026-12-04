import { describe, expect, it } from "vitest";
import { getFriendlyRequestStatus, getRequestStatusGroup, ON_THE_WAY_STATUSES } from "@/lib/requests/status-labels";

describe("request status labels", () => {
  it.each([
    ["PENDING", "on-the-way", "Waiting for approval"],
    ["APPROVED", "on-the-way", "Downloading"],
    ["SUBMITTED", "on-the-way", "Downloading"],
    ["COMPLETED", "ready", "Ready to play"],
    ["ALREADY_EXISTS", "ready", "Ready to play"],
    ["FAILED", "failed", "Failed"],
    ["REJECTED", "declined", "Declined"]
  ] as const)("%s is %s, shown as %s", (status, group, label) => {
    expect(getRequestStatusGroup(status)).toBe(group);
    expect(getFriendlyRequestStatus(status)).toBe(label);
  });

  it("treats exactly PENDING, APPROVED and SUBMITTED as on the way", () => {
    expect([...ON_THE_WAY_STATUSES].sort()).toEqual(["APPROVED", "PENDING", "SUBMITTED"]);
  });
});
