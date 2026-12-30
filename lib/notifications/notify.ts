import { prisma } from "@/lib/db/prisma";
import { getRuntimeConfig } from "@/lib/settings/store";
import { isEmailConfigured, sendEmail } from "@/lib/notifications/email";
import { sendPushToUser } from "@/lib/notifications/push";
import { findJellyfinLink } from "@/lib/jellyfin/link";

export type RequestEvent = {
  userId: string;
  kind: "ready" | "failed";
  artistName: string;
  albumTitle?: string | null;
  reason?: string | null;
};

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export const buildNotificationMessage = (event: RequestEvent, appUrl: string, jellyfinLink?: string | null) => {
  const { kind, artistName, albumTitle, reason } = event;
  const url = `${appUrl.replace(/\/+$/, "")}/requests`;
  const jellyfin = kind === "ready" ? jellyfinLink ?? null : null;
  const subject =
    kind === "ready"
      ? `Ready: ${albumTitle} by ${artistName}`
      : albumTitle
        ? `Couldn't get ${albumTitle} by ${artistName}`
        : `Couldn't get anything by ${artistName}`;
  const what = albumTitle ? `${albumTitle} — ${artistName}` : artistName;
  const line = kind === "ready" ? `${what} is ready to play.` : `We couldn't get ${what}.${reason ? ` ${reason}.` : ""}`;
  const text = `${line}\n\n${jellyfin ? `Open in Jellyfin: ${jellyfin}\n\n` : ""}${url}`;
  const html =
    `<p>${escapeHtml(line)}</p>` +
    (jellyfin ? `<p><a href="${escapeHtml(jellyfin)}">Open in Jellyfin</a></p>` : "") +
    `<p><a href="${escapeHtml(url)}">Open Songarr</a></p>`;
  const push = {
    title: kind === "ready" ? "Ready to play" : "Request failed",
    body: kind === "failed" && reason ? `${what} · ${reason}` : what,
    // Jellyfin when it has an outside address; else relative, which sw.js resolves against Songarr's own origin
    url: jellyfin ?? "/requests"
  };
  return { subject, text, html, push };
};

export const notifyRequestEvent = async (event: RequestEvent): Promise<void> => {
  let message: ReturnType<typeof buildNotificationMessage>;
  try {
    const config = await getRuntimeConfig();
    const jellyfin = event.kind === "ready" ? await findJellyfinLink(config, event.artistName, event.albumTitle) : null;
    message = buildNotificationMessage(event, config.appUrl, jellyfin);
    const user = await prisma.user.findUnique({ where: { id: event.userId }, select: { email: true, blockedAt: true } });
    if (user?.blockedAt) return;
    if (user?.email && isEmailConfigured(config)) {
      try {
        await sendEmail(config, { to: user.email, subject: message.subject, text: message.text, html: message.html });
      } catch (error) {
        console.error("Email notification failed", error);
      }
    }
  } catch (error) {
    console.error("Notification setup failed", error);
    return;
  }
  try {
    await sendPushToUser(event.userId, message.push);
  } catch (error) {
    console.error("Push notification failed", error);
  }
};
