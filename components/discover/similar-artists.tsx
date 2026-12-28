"use client";

import type { Route } from "next";
import Link from "next/link";
import { useEffect, useState } from "react";
import { buildArtistHref } from "@/components/discover-client";
import { CoverImage } from "@/components/ui/cover-image";
import { readJsonLines } from "@/lib/http/read-json-lines";

type SimilarArtist = { name: string; image?: string; foreignArtistId?: string | null };
type Line = { title?: string; artists?: SimilarArtist[]; name?: string; foreignArtistId?: string | null };

// Names and pictures arrive first; each card becomes a link once Lidarr has found that artist
export function SimilarArtists({ from }: { from: string }) {
  const [title, setTitle] = useState("");
  const [artists, setArtists] = useState<SimilarArtist[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/discover/similar", { signal: controller.signal });
        if (!response.ok || !response.body) return;
        await readJsonLines(response.body, (value) => {
          const line = value as Line;
          if (line.artists) {
            setTitle(line.title ?? "");
            setArtists(line.artists);
          } else if (line.name) {
            setArtists((current) =>
              current.map((artist) => (artist.name === line.name ? { ...artist, foreignArtistId: line.foreignArtistId ?? null } : artist))
            );
          }
        });
      } catch {
        // The row just stays hidden
      }
    })();
    return () => controller.abort();
  }, []);

  if (!artists.length) return null;

  return (
    <section aria-labelledby="similar-artists" className="space-y-3">
      <h2 id="similar-artists" className="text-sm font-semibold text-text md:text-base">{title}</h2>
      <div className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-1">
        {artists.map((artist) => {
          const body = (
            <>
              <CoverImage
                alt={artist.name}
                src={artist.image}
                sizes="112px"
                className="relative h-28 w-28 overflow-hidden rounded-full border border-[var(--edge)] bg-panel-2"
                imageClassName="object-cover"
              />
              <span className="mt-1.5 block truncate text-center text-xs font-semibold text-text">{artist.name}</span>
            </>
          );
          // undefined: still looking; null: Lidarr couldn't find it, so search for the name instead
          const href =
            artist.foreignArtistId === undefined
              ? undefined
              : artist.foreignArtistId
                ? buildArtistHref({ artistName: artist.name, foreignArtistId: artist.foreignArtistId, from })
                : (`/discover?q=${encodeURIComponent(artist.name)}` as Route);
          return href ? (
            <Link key={artist.name} href={href} className="w-28 shrink-0 snap-start">{body}</Link>
          ) : (
            <div key={artist.name} aria-busy="true" className="w-28 shrink-0 snap-start opacity-70">{body}</div>
          );
        })}
      </div>
    </section>
  );
}
