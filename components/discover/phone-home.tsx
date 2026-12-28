import type { Route } from "next";
import Link from "next/link";
import { formatRelativeDay, PhoneRequestRow } from "@/components/requests/phone-request-row";
import { CoverImage } from "@/components/ui/cover-image";
import type { OnTheWayRequest } from "@/lib/discover/home";

export type FreshShelfItem = {
  key: string;
  title: string;
  artistName: string;
  href?: Route;
  image?: string;
};

type Props = {
  onTheWay: OnTheWayRequest[];
  fresh: FreshShelfItem[];
};

// Phone landing screen (below md): what's on its way to you, then what just arrived
export function PhoneHome({ onTheWay, fresh }: Props) {
  if (!onTheWay.length && !fresh.length) {
    return null;
  }

  return (
    <div className="space-y-7 md:hidden">
      {onTheWay.length ? (
        <section aria-labelledby="phone-home-requests" className="space-y-1">
          <div className="flex items-baseline justify-between">
            <h2 id="phone-home-requests" className="text-sm font-semibold text-text">Your requests</h2>
            <Link href="/requests" className="text-xs font-medium text-accent">See all</Link>
          </div>
          <div className="divide-y divide-[var(--edge)]">
            {onTheWay.map((request) => (
              <PhoneRequestRow
                key={request.id}
                title={request.requestType === "ALBUM" && request.albumTitle ? request.albumTitle : request.artistName}
                subtitle={`${request.artistName} · ${formatRelativeDay(request.createdAt)}`}
                status={request.status}
              />
            ))}
          </div>
        </section>
      ) : null}

      {fresh.length ? <ReleaseShelf id="phone-home-fresh" title="New in the library" items={fresh} /> : null}
    </div>
  );
}

// A row of covers that scrolls sideways
export function ReleaseShelf({ id, title, items }: { id: string; title: string; items: FreshShelfItem[] }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="text-sm font-semibold text-text md:text-base">{title}</h2>
      <div className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-1">
        {items.map((item) => {
          const body = (
            <>
              <CoverImage
                alt={item.title}
                src={item.image}
                sizes="112px"
                className="relative h-28 w-28 overflow-hidden rounded-xl border border-[var(--edge)] bg-panel-2"
                imageClassName="object-cover"
              />
              <span className="mt-1.5 block truncate text-xs font-semibold text-text">{item.title}</span>
              <span className="block truncate text-[11px] text-muted">{item.artistName}</span>
            </>
          );
          return item.href ? (
            <Link key={item.key} href={item.href} className="w-28 shrink-0 snap-start">{body}</Link>
          ) : (
            <div key={item.key} className="w-28 shrink-0 snap-start">{body}</div>
          );
        })}
      </div>
    </section>
  );
}
