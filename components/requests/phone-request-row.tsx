import type { RequestStatus } from "@prisma/client";
import { IconMusic } from "@/components/ui/icons";
import { getFriendlyRequestStatus, getRequestStatusGroup, type RequestStatusGroup } from "@/lib/requests/status-labels";

const DAY_MS = 24 * 60 * 60 * 1000;
const relativeDays = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

// Calendar days, not 24-hour spans: last night at 23:30 is "yesterday" this morning
export const formatRelativeDay = (iso: string, now: Date = new Date()): string =>
  relativeDays.format(Math.round((startOfDay(new Date(iso)) - startOfDay(now)) / DAY_MS), "day");

const PILL_CLASS: Record<RequestStatusGroup, string> = {
  "on-the-way": "bg-accent/10 text-accent",
  ready: "badge-available",
  failed: "bg-danger/10 text-danger",
  declined: "bg-danger/10 text-danger"
};

type Props = {
  title: string;
  subtitle: string;
  status: RequestStatus;
  failureReason?: string | null;
  onRetry?: () => void;
  retrying?: boolean;
  jellyfinUrl?: string | null;
};

// Phone list row for a request; requests store no cover art, so a music-note tile stands in.
// On the narrowest phones a long status pill wraps under the title rather than squeezing it.
export function PhoneRequestRow({ title, subtitle, status, failureReason, onRetry, retrying = false, jellyfinUrl }: Props) {
  return (
    <div className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 py-2">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--edge)] bg-panel-2 text-muted">
        <IconMusic className="h-5 w-5" aria-hidden />
      </div>
      <div className="min-w-[7rem] flex-1">
        <p className="truncate text-sm font-semibold text-text">{title}</p>
        <p className="truncate text-xs text-muted">{subtitle}</p>
        {failureReason && getRequestStatusGroup(status) === "failed" ? (
          <p className="line-clamp-2 text-xs text-danger">{failureReason}</p>
        ) : null}
        {onRetry && status === "FAILED" ? (
          <button type="button" onClick={onRetry} disabled={retrying} className="mt-1 min-h-9 text-xs font-semibold text-accent underline-offset-2 hover:underline disabled:opacity-60">
            {retrying ? "Trying again..." : "Try again"}
          </button>
        ) : null}
        {jellyfinUrl && getRequestStatusGroup(status) === "ready" ? (
          <a href={jellyfinUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-9 items-center text-xs font-semibold text-accent underline-offset-2 hover:underline">
            Open in Jellyfin
          </a>
        ) : null}
      </div>
      <span className={`ml-auto shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${PILL_CLASS[getRequestStatusGroup(status)]}`}>
        {getFriendlyRequestStatus(status)}
      </span>
    </div>
  );
}
