import type { Route } from "next";
import Link from "next/link";
import { CoverImage } from "@/components/ui/cover-image";
import { IconCheck, IconDownload } from "@/components/ui/icons";
import type { ImageAsset } from "@/lib/image-selection";

export type Album = {
  title: string;
  artistName: string;
  foreignAlbumId?: string;
  foreignArtistId?: string;
  releaseGroup?: "album" | "single";
  releaseDate?: string;
  secondaryTypes?: string[];
  releaseStatuses?: string[];
  overview?: string;
  images?: ImageAsset[];
  matchedSong?: string;
  isTracked?: boolean;
  hasFiles?: boolean;
};

// Phone: a plain row. md+: the card look discover had before (written out in full so Tailwind sees every class)
const RELEASE_CARD_CLASS_NAME =
  "group py-2 motion-safe:animate-fade-in-up md:rounded-2xl md:border md:border-[var(--edge)] md:bg-panel md:p-4 md:shadow-[0_18px_42px_rgba(17,13,22,0.08)] md:transition-all md:hover:-translate-y-0.5 md:hover:border-[var(--edge-bright)] md:hover:bg-panel-2/45 md:hover:shadow-[0_22px_54px_rgba(17,13,22,0.12)]";
const RELEASE_TITLE_CLASS_NAME =
  "block text-base font-medium leading-snug tracking-tight text-text line-clamp-3 break-words [overflow-wrap:anywhere]";

export const getReleaseYearLabel = (releaseDate?: string): string => {
  if (!releaseDate) {
    return "Unknown year";
  }

  const timestamp = Date.parse(releaseDate);
  if (!Number.isNaN(timestamp)) {
    return String(new Date(timestamp).getFullYear());
  }

  return releaseDate.match(/\d{4}/)?.[0] ?? "Unknown year";
};

const getQuickRequestTitle = (release: Pick<Album, "isTracked" | "hasFiles">, kind: "album" | "single"): string => {
  if (release.hasFiles) {
    return "Already available";
  }

  if (release.isTracked) {
    return "Already monitored";
  }

  return `Request ${kind}`;
};

const Spinner = () => <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />;

type Props = {
  release: Album;
  kind: "album" | "single";
  href?: Route;
  image?: string;
  submitting: boolean;
  onRequest: () => void;
  animationDelayMs: number;
};

// One search result for an album or single: a compact row on phones, today's card from md up.
// Each layout has its own Request control; only one is displayed (the other is display:none).
export function ReleaseCard({ release, kind, href, image, submitting, onRequest, animationDelayMs }: Props) {
  const requestDisabled = submitting || Boolean(release.isTracked);
  const requestLabel = `Request ${release.title}`;
  const requestTitle = getQuickRequestTitle(release, kind);
  const year = getReleaseYearLabel(release.releaseDate);

  return (
    <article className={RELEASE_CARD_CLASS_NAME} style={{ animationDelay: `${animationDelayMs}ms` }}>
      <div className="md:hidden">
        <PhoneReleaseRow release={release} kind={kind} href={href} image={image} submitting={submitting} onRequest={onRequest} />
      </div>

      {/* Desktop card (unchanged look) */}
      <div className="hidden gap-4 md:flex">
        <div className="relative h-24 w-24 sm:h-32 sm:w-32 shrink-0 overflow-hidden rounded-xl border border-[var(--edge)] bg-panel-2">
          {href ? (
            <Link href={href} className="block h-full w-full">
              <CoverImage
                alt={release.title}
                src={image}
                sizes="(min-width: 640px) 128px, 96px"
                className="relative h-full w-full"
                imageClassName="object-cover transition-transform duration-300 group-hover:scale-105"
              />
            </Link>
          ) : (
            <CoverImage
              alt={release.title}
              src={image}
              sizes="96px"
              className="relative h-full w-full"
              imageClassName="object-cover transition-transform duration-300 group-hover:scale-105"
            />
          )}
          {release.hasFiles && (
            <div className="absolute left-1 top-1 inline-flex items-center gap-1 rounded-full badge-available px-1.5 py-0.5 text-[10px] font-medium">
              <svg className="h-2.5 w-2.5" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
              </svg>
            </div>
          )}
          {!release.hasFiles && release.isTracked && (
            <div className="absolute left-1 top-1 rounded-full badge-tracked px-1.5 py-0.5 text-[10px] font-medium">
              Tracked
            </div>
          )}
          {!release.hasFiles ? (
            <button
              type="button"
              onClick={onRequest}
              disabled={requestDisabled}
              className="quick-icon"
              aria-label={requestLabel}
              title={requestTitle}
            >
              {submitting ? <Spinner /> : release.isTracked ? <IconCheck className="h-4 w-4" /> : <IconDownload className="h-4 w-4" />}
              <span className="sr-only">Quick download {kind}</span>
            </button>
          ) : null}
        </div>
        <div className="min-w-0 flex-1">
          {href ? (
            <Link href={href} className={`${RELEASE_TITLE_CLASS_NAME} hover:text-accent-hover`}>
              {release.title}
            </Link>
          ) : (
            <h3 className={RELEASE_TITLE_CLASS_NAME}>{release.title}</h3>
          )}
          <p className="truncate text-sm text-muted">{release.artistName}</p>
          {release.matchedSong ? (
            <p className="truncate text-xs text-accent" title={`Contains “${release.matchedSong}”`}>
              ♪ {release.matchedSong}
            </p>
          ) : null}
          <p className="mt-1.5 text-xs text-muted">{year}</p>
        </div>
      </div>
    </article>
  );
}

type PhoneReleaseRowProps = Omit<Props, "animationDelayMs">;

// Phone list row for a release: small cover, title and year, and a Request pill or "✓ Have it"
export function PhoneReleaseRow({ release, kind, href, image, submitting, onRequest }: PhoneReleaseRowProps) {
  const year = getReleaseYearLabel(release.releaseDate);

  return (
    <div className="flex min-h-14 items-center gap-3">
      {href ? (
        <Link href={href} className="flex min-w-0 flex-1 items-center gap-3">
          <PhoneRowBody release={release} image={image} year={year} />
        </Link>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <PhoneRowBody release={release} image={image} year={year} />
        </div>
      )}
      {release.hasFiles ? (
        <span className="badge-available shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold">✓ Have it</span>
      ) : (
        <button
          type="button"
          onClick={onRequest}
          disabled={submitting || Boolean(release.isTracked)}
          aria-label={`Request ${release.title}`}
          title={getQuickRequestTitle(release, kind)}
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-3 text-xs font-semibold text-accent transition-colors disabled:opacity-50"
        >
          {submitting ? <Spinner /> : null}
          {release.isTracked ? "Requested" : "Request"}
        </button>
      )}
    </div>
  );
}

function PhoneRowBody({ release, image, year }: { release: Album; image?: string; year: string }) {
  return (
    <>
      <CoverImage
        alt={release.title}
        src={image}
        sizes="44px"
        className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-[var(--edge)] bg-panel-2"
        imageClassName="object-cover"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-text">{release.title}</span>
        <span className="block truncate text-xs text-muted">
          {release.artistName} · {year}
        </span>
        {release.matchedSong ? <span className="block truncate text-[11px] text-accent">♪ {release.matchedSong}</span> : null}
      </span>
    </>
  );
}
