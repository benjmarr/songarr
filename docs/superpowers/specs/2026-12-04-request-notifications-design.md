# Request notifications — design

Date: 2026-12-04 · Status: draft for approval

## Why

Friends request albums on their phones and then have to keep opening Songarr to see whether
anything arrived. They should be told — by email, by a phone notification, or both — when a
request is ready or has failed, and the phone Requests list should say *why* something failed.

## Goals

- Notify the person who made a request when it becomes **ready** or **fails**.
- Two channels only: **email** and **web push** (phone/browser notifications). Each person opts in
  to each channel themselves.
- Detect arrivals in the background, without anyone having the app open.
- Treat a request that hasn't arrived within the requester's own time limit (default **3 days**,
  allowed range set by the admin, default **6 hours – 30 days**) as failed ("stuck"), and still mark
  it ready and notify if it turns up later.
- Notify for **artist** requests too, per album as each arrives by default; each person can switch to
  "first album only" or "off".
- Show the failure reason in the phone Requests list.

## Non-goals

- Discord, ntfy, Telegram, SMS, or any other channel.
- Notifying admins about new requests or approvals.
- An "everything by this artist has arrived" notification (Lidarr often never finds a few albums).
- Digest/batched emails, quiet hours, preferences beyond the ones in this doc.
- Automatically retrying stuck downloads (Lidarr keeps monitoring on its own).

## Anti-goals

- Duplicate notifications for the same event (e.g. two checks racing, or a page-load sync and the
  background check both completing the same request).
- A notification for a failure the person is already looking at: an instant Lidarr refusal while
  they tap Request is shown on screen as today, not sent.
- Secrets in the clear: the SMTP password and the push private key are stored encrypted, like the
  existing Lidarr/Jellyfin API keys, and never sent to the browser.
- Breaking anything for people who never turn notifications on.

## Constraints

- Single Songarr container per environment (stable and dev each have their own database).
- Next.js 16 app router, Prisma/Postgres, existing `encryptText`/`decryptText`, existing admin
  Settings form and `/account` page (phone Account tab).
- iPhone web push only works when Songarr is added to the home screen (iOS 16.4+); the manifest from
  v0.5.0 already makes that possible.
- No changes to `/opt/docker/docker-compose.yml`.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Timer inside the Songarr server, started from Next.js `instrumentation.ts` | Nothing to deploy or configure; only runs while the container runs, and the first check after a restart catches up. |
| B | Separate worker container | Isolated from web crashes, but a new compose service for stable and dev and two containers per release. |
| C | Host cron calling a secret endpoint | Extra crontab and shared secret outside the repo. |

Chosen by the user: **A**, with failures defined as option **(b)**: ready + stuck-after-N-days.

## Design

### Background check (every 5 minutes)

- Started once per server process from `instrumentation.ts` `register()` (Node runtime only).
  Skips quietly while the app isn't set up or Lidarr isn't configured; logs and carries on if one run
  throws. Runs are not allowed to overlap, and dev hot-reload must not start a second timer
  (guard on `globalThis`).
- Each run, for **album** requests:
  1. **SUBMITTED** → if Lidarr has the album fully → **COMPLETED**, notify "ready".
  2. **SUBMITTED** and submitted longer ago than the stuck limit → **FAILED** with reason
     `Not found after N days`, marked as stuck, notify "failed".
  3. **FAILED and stuck** → if Lidarr now has the album → **COMPLETED**, notify "ready".
- Each run, for **artist** requests (SUBMITTED, COMPLETED, or FAILED-and-stuck):
  1. Fetch the artist's albums from Lidarr and find those fully available that haven't been
     notified for this request yet (recorded per request, e.g. a list of Lidarr album ids).
  2. First album arrives → request becomes **COMPLETED** (shows "Ready"); stuck ones recover the same way.
  3. Notify according to the requester's artist setting:
     - **Every album** (default): one "ready" notification per newly arrived album, naming the album.
     - **First album only**: only the notification for the first arrival.
     - **Off**: none (status still updates).
  4. Nothing has arrived within the requester's time limit → **FAILED**, stuck, `Not found after …`,
     notify "failed" unless their artist setting is Off.
  5. Albums that arrive later (incl. future releases Lidarr picks up) keep notifying in "every
     album" mode for as long as the request exists. Albums already in the library when the request
     was made are recorded at submit time and never notified.
- The existing on-page sync (`syncSubmittedAlbumRequests`, used by Discover and the Requests API)
  must notify too, so the transition + notify lives in one shared place both call.
- **Exactly once:** a status change counts only if a conditional update (`where status = <old>`)
  changed the row; only that caller sends notifications.

### Which transitions notify

| Transition | Notify? |
|---|---|
| → COMPLETED (any path) | Yes, "ready" |
| → FAILED by the stuck rule | Yes, "failed" |
| → FAILED when an admin approves a pending request and Lidarr refuses it | Yes, "failed" |
| → FAILED instantly while the requester taps Request | No (shown on screen) |
| Artist request: each newly arrived album / first album / none | Per the requester's artist setting |
| ALREADY_EXISTS, REJECTED | No |

### Stuck timing

- New `Request.submittedAt` (set whenever a request becomes SUBMITTED; existing rows backfilled
  from `createdAt`). The stuck clock starts there, so a request that waited for approval isn't
  instantly stuck.
- New `Request.stuck` boolean (or equivalent marker) to tell stuck failures apart from hard ones.
- **Per person**, on the Account page: "Tell me a request failed if it hasn't arrived within
  [ 3 ] [days ▾]" (hours or days). New `User` field stored in hours; default 72.
- **Admin Settings** sets the allowed range: minimum (default **6 hours**) and maximum (default
  **30 days**); the minimum can't be below 1 hour or above the maximum. A person's value is
  validated against the range when saved, and clamped into it when used (so narrowing the range
  later takes effect without editing anyone's account).
- Failure reason text uses the unit they chose, e.g. `Not found after 6 hours` / `after 3 days`.
- On first deploy, requests already SUBMITTED for longer than the limit become stuck on the
  first run. Nobody has notifications set up yet at that point, so nothing is sent.

### Email

- `nodemailer` over SMTP. Admin Settings gets a **Email (SMTP)** section: host, port, username,
  password (stored encrypted, write-only in the UI like API keys), from address, and a **Send test
  email** button that sends to the admin's own address (from their Account page; the button
  says so if it's empty). TLS: implicit on port 465, STARTTLS otherwise.
- Email is off for everyone until SMTP is configured.
- New `User.email` (optional). Set on the Account page; empty means no email notifications.
- Message: subject `Ready: <Album> by <Artist>` / `Couldn't get <Album> by <Artist>` (artist
  requests that fail: `Couldn't get anything by <Artist>`); short plain
  text + simple HTML body with the reason (for failures) and a link to `<appUrl>/requests`.

### Phone / browser notifications (web push)

- `web-push` library with VAPID keys generated automatically on first use and stored in AppConfig
  (private key encrypted).
- New `PushSubscription` table: user, endpoint (unique), keys, created. Subscriptions that the push
  service reports as gone (404/410) are deleted.
- `public/sw.js` service worker: shows the notification and opens `/requests` when tapped.
- Account page **Notifications** card:
  - Email field + Save.
  - The time-limit setting (above).
  - "Artist requests: notify me" → Every album (default) / First album only / Off.
  - "Turn on phone notifications" button → permission prompt → subscription saved for *this
    device*; "Turn off" removes it. A person can have several devices.
  - On iPhone Safari when not installed: a hint to Add to Home Screen first instead of the button.
  - If the browser blocked permission: a short note saying so.
- Notification text: title `Ready to play` / `Request failed`, body `<Album> — <Artist>` (+ reason).

### Failure reason on phone

- `PhoneRequestRow` shows the failure reason (one or two lines, danger colour) under the
  title when status is FAILED, matching what the desktop table already shows.

## Testing

- Unit tests: transition rules (incl. exactly-once and the instant-failure exception), stuck timing
  with `submittedAt` and the days setting, stuck→ready recovery, sender selection (email only when
  SMTP + user email are set; push per subscription, gone subscriptions deleted), phone failure reason.
- Senders are mocked in tests; real delivery is checked by hand with the Send test email button and
  a phone on dev.

## Left to the builder

- File/module layout, exact copy beyond the strings above, HTML email styling (keep it plain).
- How the stuck marker is stored (boolean vs reason prefix), as long as it's unambiguous.
- Logging detail for failed sends (log and continue; a send failure never changes request status).
