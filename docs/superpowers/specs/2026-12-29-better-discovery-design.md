# Better discovery — design

## Why

The home page (Discover) only shows what the library already has: "Fresh this week" (albums imported in the last 7 days), counts, and the user's own requests. Users need help finding music they *don't* have yet.

## Goals

1. **Similar artists**, personal to each user.
2. **New releases** from artists already in the library.
3. **30-second previews** on the album page, to try before requesting.

## Non-goals

- Previews anywhere other than the album page (no play buttons on home cards).
- Upcoming (unreleased) albums.
- Any new settings or options.

## Anti-goals

- The home page must not get slower to appear. Slow Lidarr lookups must never block it.
- A failed Deezer or Lidarr call must not break the home page or the album page. The affected row or play button just doesn't appear.

## Approaches considered

- **Previews:** (A) the browser plays Deezer's preview URL directly, with a CSP change; or (B) Songarr proxies the audio. **Picked A**: a one-line CSP change instead of a new proxy route that would need locking down. Trade-off: each browser contacts Deezer directly.
- **Home loading:** (A) new releases render with the page, and similar artists stream afterwards like search; or (B) both load after the page. **Picked A**: new releases come from Lidarr and are quick, and only similar artists need slow lookups.

## 1. Similar artists

**Seeds (whose taste):**
1. The user's own requests: the artists of their 5 most recent requests (distinct by artist name, any status except REJECTED). Title: "Similar to what you've requested".
2. If the user has no requests: 5 library artists, a fresh random 5 each day (seeded by date, so the row is stable within a day). Title: "Because your library has…".
3. If the library is empty too: Deezer's chart of popular artists (`/chart/0/artists`). Title: "Popular right now".

**Picking artists (Deezer):**
- For each seed name, find the Deezer artist with `/search/artist`, keeping only a close name match (reuse `isCloseArtistName`). Then fetch `/artist/{id}/related`.
- Mix the results by taking each seed's 1st, then each seed's 2nd, and so on.
- Drop the seeds themselves, artists already in the Lidarr library (compare with `normalizeReleaseText`), and duplicates. Keep 10.
- Each item is `{ name, picture }`, using Deezer's `picture_medium` passed through the existing signed image proxy.

**Streaming (like search):**
- `GET /api/discover/similar` (signed-in users only), which returns NDJSON.
  - First line: `{ title, artists: [{ name, image }] }`, as soon as Deezer answers.
  - Then one line per artist as its Lidarr lookup finishes: `{ name, foreignArtistId }`, or `{ name, foreignArtistId: null }` if the lookup failed or found nothing.
- Lidarr lookups run in parallel and match by name.
- **Caching:**
  - Each name's lookup result (the MusicBrainz ID) is cached for a week via `readJsonCache`/`writeJsonCache`. Cache hits are sent in the first line, so repeat visits need no waiting.
  - The Deezer picks for a set of seeds are cached for a day.
- Uses the same search rate limit as `/api/search/*`.

**On the page:**
- A horizontal row on the home page, phone and desktop, styled like the existing shelves.
- A card is tappable once it has a `foreignArtistId`, and opens the artist page (`buildArtistHref`). Until then it shows a subtle loading state.
- If the lookup failed, tapping runs a normal search for the name.
- If Deezer fails entirely, the row is hidden.

## 2. New from artists you have

- Server-rendered with the page, from data `getDiscoverHomeData` already fetches or can fetch from Lidarr (`/api/v1/album`, `/api/v1/artist`).
- **Which albums:** albums and singles by library artists with a `releaseDate` in the last **60 days**, not in the future, and not fully downloaded. Newest first, up to 10.
- **Row:** "New from artists you have", in the same style as "Fresh this week", using the existing release cards, so the Request button works as it does elsewhere.
- Known limit: Lidarr learns of new albums only when it refreshes an artist (roughly daily), so a release can appear a day late.
- Hidden when empty, or when Lidarr is unavailable.

## 3. Previews on the album page

- When the album page loads, the album API (`/api/search/album/[albumId]`) also asks Deezer:
  1. Search `/search/album?q=artist:"<artist>" album:"<title>"`.
  2. Pick the first result where `isSameRelease` matches.
  3. Fetch `/album/{id}/tracks`.
- Each Lidarr track gets a `previewUrl` from the Deezer track with the same normalized, cleaned title. Deezer previews are signed and expire, so they are fetched fresh and never cached for longer than about an hour.
- Tracks with a preview get a play/pause button beside them. Only one plays at a time, and starting another stops the first. The button has an accessible label: "Play preview of <track>".
- CSP: add `media-src 'self' https://*.dzcdn.net` (the host Deezer's preview URLs use).
- If Deezer fails or there's no match: no play buttons. The page is otherwise unchanged.

## Left to the builder

- Exact component structure, loading skeleton look, and the daily-seed random function.
- Tests: the seed choice (requests → library → chart), the merging and exclusion of picks, the stream order, title matching for previews, and the new-releases filter (window, future dates, downloaded albums).
