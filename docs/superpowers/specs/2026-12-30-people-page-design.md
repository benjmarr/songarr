# People page — design

## Why

Songarr is getting a public address. Anyone with a Jellyfin login can sign in, and gets a Songarr account automatically as a normal user. Today an admin can't:
- see who has signed in;
- change someone's role;
- sign them out;
- block them.

The People page is also where per-person request limits live.

## Goals

1. An admin-only **People** page listing everyone, with who's signed in now.
2. **Change role** (admin ↔ user), **sign out everywhere**, and **block / unblock**.
3. A **request limit**: by default 15 requests per rolling 7 days, changeable per person to any number or no limit.

## Non-goals

- Approval of new sign-ups. They get in straight away, as now (option A). The page is how an admin spots and blocks them.
- An activity log of admin actions. The `AuditLog` table stays unused.
- Changing anything in Jellyfin.
- Deleting people. Blocking keeps their requests and history.

## Anti-goals

- Songarr must never be left with no usable admin.
- A blocked person must not keep access through an existing session, or by signing in again with Jellyfin.

## Approaches considered

- **Blocking:**
  - **Picked:** a `blockedAt` mark on the user, plus deleting their sessions, plus a refusal at sign-in and on every authenticated request.
  - Rejected: deleting sessions alone, because they could sign straight back in.
  - Rejected: disabling them in Jellyfin, because it changes Jellyfin and cuts off their music.
- **Counting requests:**
  - **Picked:** count the person's requests from the last 7 days at the moment they request. It's always right, with nothing to reset.
  - Rejected: a stored counter, which can drift when a request fails partway through.

## Design

### Data

- `User.blockedAt DateTime?`: null means active.
- `User.requestLimit Int?` and `User.requestLimitMode` enum `DEFAULT | CUSTOM | UNLIMITED`, default `DEFAULT`. `requestLimit` is used only when the mode is `CUSTOM`, and must be 1 or more.
- `AppConfig.defaultRequestLimit Int @default(15)`: must be 1 or more.
- One migration adds all four.

### Blocking

- **Signing in:**
  - Jellyfin and password sign-in both refuse a blocked account with 403 "Your account has been blocked".
  - For Jellyfin, the existing account is found by `jellyfinUserId`, so a blocked person stays blocked.
- **Every request:**
  - `getAuthenticatedUser` (`lib/auth/session.ts`, API routes) treats a blocked user as signed out.
  - So does `getCurrentUser` (`lib/auth/server.ts`, pages).
  - This is the backstop if a session somehow survives.
- **Blocking someone** sets `blockedAt` and deletes all their sessions in one transaction. Unblocking clears `blockedAt`.
- **Their requests** are left alone. Open ones keep being tracked, but they get no notifications while blocked, because notifications skip blocked users.

### Actions and their safety rules

- **Admin-only routes**, all using `requireAdmin` and `validateMutationRequest`:
  - `GET /api/people`: the list.
  - `PATCH /api/people/[id]`: takes `{ action: "role", role } | { action: "block" } | { action: "unblock" } | { action: "signOut" } | { action: "limit", mode, limit? }`.
- **Refused with 400:**
  - Changing your own role, blocking yourself, or signing yourself out from this page. Your own row shows no actions.
  - Demoting or blocking the **last active admin**.
- **Changing role** takes effect on their next page load, since the role is read from the database on every request. No sign-out is needed.

### Request limit

- **Effective limit:**
  - `UNLIMITED` means none.
  - `CUSTOM` means `requestLimit`.
  - `DEFAULT` means `AppConfig.defaultRequestLimit`.
  - Admins on `DEFAULT` have no limit. An admin can still be given a custom limit.
- **What counts:** the person's requests with `createdAt` in the last 7 days, whether album or artist (each counts as 1), except those with status `REJECTED`.
  - A duplicate that returns an existing request creates nothing, so it doesn't count.
  - "Try again" creates nothing, so it doesn't count.
- **Enforcement:**
  - `createAlbumRequest` and `createArtistRequest` check the count only when a new request would be created. Asking again for something already requested still returns the existing request, even at the limit. *(Builder's call.)*
  - Over the limit, they refuse with 429: "You've reached your limit of N requests this week. Your next one is free in <time>." The time is until the oldest counted request turns 7 days old, written relatively: "in 3 hours", "in 2 days". *(Builder's call: relative, because the server runs on UTC and a weekday could be a day off for the person.)*
  - `shortcut: two requests sent at the same instant can both pass at N-1, so one person can go 1 over; fine for a handful of users`
- **What people see:**
  - Their Requests page shows "X of N requests this week" when they have a limit.
  - The Request buttons show the server's refusal as the usual error toast. No separate client-side check.

### Settings

- Admin → Settings, Requests section: "Requests per person per week". A number, 1 or more, default 15.

### People page

- **Where it lives:** `/admin/people`, added to the admin navigation (`components/app-header.tsx`, next to "Manage Requests" and "Settings"). On phones it goes wherever the other admin pages are reached.
- **One row per person:**
  - name;
  - Jellyfin or Local;
  - role;
  - last sign-in (relative, e.g. "3 days ago", or "Never");
  - number of requests (all time) and number this week;
  - "Signed in" if they have an unexpired session;
  - "Blocked" badge when blocked.
- **Actions per row** (none on your own row):
  - Make admin / Make user;
  - Sign out everywhere;
  - Block / Unblock;
  - Request limit, a select: Default (N) / Custom… / No limit.
- **Confirmation:** blocking and changing role ask first with the existing `ConfirmDialog`. After an action the row updates and a toast confirms.
- **Order:** blocked people last, everyone else by last sign-in, newest first.

## Tests the builder must include

- Blocking:
  - a blocked user is refused at Jellyfin and password sign-in;
  - an existing session stops working on the API and on pages;
  - blocking deletes their sessions.
- Last-admin rules: you can't demote or block yourself, or the last active admin.
- Limit:
  - default 15;
  - custom number;
  - no limit;
  - admins on default are unlimited;
  - rejected requests don't count;
  - a request older than 7 days frees a slot;
  - the refusal message gives the right time until the next free request.
- `/api/people`: admin only.

## Left to the builder

- Exact layout of the People page on phone and desktop. Follow the Requests page: cards on phones, a table on desktop.
- Exact wording of the confirm dialogs.
