# Phone UI

## Why

Friends use Songarr on their phones at https://musicrequests.marrb.dev to do one thing: search for music and request it. Nothing is broken on a phone today, but every page is the desktop layout squeezed down. It has big page headings, boxes inside boxes, about 4 results per screen and a "Menu" button in the top corner, and it looks wrong. The admin pages are used from a Mac and stay as they are.

## Goals

- Below 768px wide (Tailwind `md`, the width where the header already switches to its phone menu), the friend-facing pages rearrange into a phone layout built around search → request.
- Optionally installable to the home screen, opening full-screen like an app, without ever asking.

## Non-goals

- No change to the desktop layout (768px and wider).
- No phone redesign of the admin pages (`/admin/requests`, `/admin/settings`), setup, or login. Login already stacks well on a phone.
- No separate phone-only pages or routes for the same content: one set of pages, one copy of the search and request logic.
- No cover art on request rows yet. Requests don't store it (see "Later").

## Anti-goals

- Anything that nags: no install banners, no "get the app" prompts, no pop-ups.
- Different behaviour between phone and desktop. Search ranking, request rules and statuses are identical; only the layout changes.

## Approaches considered

1. **Phone layout within the existing pages (chosen).** The same pages switch layout below 768px. Desktop is untouched, and every fix lands on both. The constraint is that the phone layout shares each page's structure.
2. **Separate phone-only screens.** This gives the most freedom, but search, results and requesting would exist twice, and every fix would need doing twice. Rejected.
3. **Home-screen app mode (chosen, on top of 1).** A web app manifest and Apple tags, so "Add to Home Screen" opens Songarr full-screen with its icon. Included on the condition that it never prompts.

## Decided design

Mockups were reviewed in the browser: the bottom tab bar, the landing screen, and the artist, album and Requests screens.

### Navigation (phone only)

- A tab bar fixed to the bottom with three tabs: **Search** (`/discover` and everything under it), **Requests** (`/requests`) and **Account** (new `/account`). The active tab is shown in the accent colour.
- The top header shrinks to just the Songarr logo, and the "Menu" button and dropdown go on phones. Desktop keeps today's header.
- When launched from the home screen, the tab bar sits above the iPhone home indicator (`env(safe-area-inset-bottom)`), and page content gets bottom padding so the last row is never hidden behind the bar.

### Search tab, before typing (the landing screen)

- The search box at the top, with no card around it and no separate "Search" button on phones: Enter or the keyboard's Go button searches.
- **Your requests on the way:** only the signed-in user's requests that are still on their way, `PENDING`, `APPROVED` or `SUBMITTED` (the same set `home.ts` already calls queued). Completed, already-existing, failed and rejected requests don't appear here; they live in the Requests tab. The section is hidden when there are none, and has a "See all" link to `/requests`. Each row shows a music-note tile (no cover), title, artist and a status pill.
- **New in the library:** the existing recent-imports data, as horizontally swipeable rows of real covers that you tap to open the album.
- Gone on phones: the big hero heading, its subtitle, the "library summary" line and the one-album-per-screen carousel.

### Search results

- Filter chips (All / Artists / Albums / Singles) in a single row that scrolls sideways instead of wrapping. The "Best match" sort sits in the same row or just under it, compact.
- Compact rows, aiming for about 9 per screen:
  - Artists: a round photo, the name, "N releases · M available", and a chevron. The whole row opens the artist.
  - Albums and singles: a 44px cover, title, "artist · year", the `♪ matched song` line when present, and on the right **Request** or "✓ Have it". Tapping the row (not the button) opens the album.

### Artist page

- A round photo and the name side by side, "✓ N releases available", and a bio clamped to two lines.
- Chips for Albums / Singles and the sort, then compact album rows with Request or "✓ Have it", as in search.
- The Icons/List toggle is hidden on phones: it's always a list.

### Album page

- The cover (about 96px) and the title side by side, with "artist · year · N tracks".
- A full-width **Request album** button, or the existing available/requested state in the same spot.
- The track list as plain rows (number, name, duration) without the table header or table border.

### Requests tab

- Title "Your requests". Filter chips: All / On the way / Ready / Failed. "Ready" means `COMPLETED` or `ALREADY_EXISTS`; "On the way" means the queued set above.
- Rows: a music-note tile, title (or artist for artist requests), "artist · relative date", and a status pill:
  - `SUBMITTED` / `APPROVED`: "Downloading"
  - `PENDING`: "Waiting for approval"
  - `COMPLETED` / `ALREADY_EXISTS`: "Ready to play"
  - `FAILED`: "Failed"
  - `REJECTED`: "Declined"
- An admin viewing `/requests` on a phone sees the same list. Moderating stays on `/admin/requests`, which is not redesigned.

### Account tab (`/account`, new)

- The signed-in username, and **Sign out**, using the existing logout button.
- For admins: links to Manage Requests and Settings. Those open the existing desktop-style pages.
- No password change here: only the local admin has a Songarr password, and it stays in Settings.
- On desktop, `/account` works too but isn't linked from the desktop header.

### Home-screen mode

- `app/manifest.ts` (Next's built-in manifest route):
  - `name` "Songarr", `display` "standalone", `start_url` "/discover"
  - background and theme colours from the light theme
  - 192px and 512px icons generated from `app/icon.png` (1024px), plus a maskable variant
- Apple: `appleWebApp` metadata (capable, title "Songarr", status bar style) and the existing `app/apple-icon.png`.
- No prompting:
  - Songarr shows no install UI of its own.
  - Android Chrome's automatic mini-infobar is suppressed: a tiny client script calls `preventDefault()` on `beforeinstallprompt` and does nothing else. Installing stays in the browser menu.
  - iOS has no automatic prompt.

### Look

The same theme, colours, fonts and dark/light behaviour as today. Phone rows use the existing tokens: `--panel`, `--edge`, `--muted`, the accent for Request buttons, and the existing available badge style for "✓ Have it".

## Constraints

- Next.js 16 / React 19 / Tailwind. Phone rules use Tailwind's responsive prefixes (desktop styles behind `md:`), not a separate stylesheet or user-agent sniffing.
- The existing tests and Playwright smoke tests must keep passing. Desktop markup that tests rely on should stay put where practical.
- Accessibility: the tab bar is a `nav` with labelled links and `aria-current` on the active tab; touch targets are at least 44px tall; the Request button keeps an accessible name that includes the album title.

## Left to the builder

- Exact spacing, icon choice for the tabs (from `components/ui/icons.tsx` or small inline SVGs), and the music-note tile style.
- Whether the phone and desktop versions of a page share components with responsive classes or render two small branches. Prefer responsive classes; split only where the structure truly differs (for example, the track table vs rows).
- Relative date wording on request rows.

## Later (not in this work)

- Cover art on request rows and in "your requests on the way" (requests don't store an image; this would need a cached lookup by `foreignAlbumId`).
