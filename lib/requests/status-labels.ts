import type { RequestStatus } from "@prisma/client";

export type RequestStatusGroup = "on-the-way" | "ready" | "failed" | "declined";

// Records keyed by status, so a new status fails the type check until it has a group and a label
const STATUS_GROUPS: Record<RequestStatus, RequestStatusGroup> = {
  PENDING: "on-the-way",
  APPROVED: "on-the-way",
  SUBMITTED: "on-the-way",
  COMPLETED: "ready",
  ALREADY_EXISTS: "ready",
  FAILED: "failed",
  REJECTED: "declined"
};

const FRIENDLY_STATUS: Record<RequestStatus, string> = {
  PENDING: "Waiting for approval",
  APPROVED: "Downloading",
  SUBMITTED: "Downloading",
  COMPLETED: "Ready to play",
  ALREADY_EXISTS: "Ready to play",
  FAILED: "Failed",
  REJECTED: "Declined"
};

export const ON_THE_WAY_STATUSES = (Object.keys(STATUS_GROUPS) as RequestStatus[]).filter(
  (status) => STATUS_GROUPS[status] === "on-the-way"
);

export const getRequestStatusGroup = (status: RequestStatus): RequestStatusGroup => STATUS_GROUPS[status];

export const getFriendlyRequestStatus = (status: RequestStatus): string => FRIENDLY_STATUS[status];
