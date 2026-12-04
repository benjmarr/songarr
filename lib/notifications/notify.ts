import { prisma } from "@/lib/db/prisma";
import { getRuntimeConfig } from "@/lib/settings/store";
import { isEmailConfigured, sendEmail } from "@/lib/notifications/email";
import { sendPushToUser } from "@/lib/notifications/push";

export type RequestEvent = {
  userId: string;
  kind: "ready" | "failed";
  artistName: string;
  albumTitle?: string | null;
  reason?: string | null;
};

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export const buildNotificationMessage = (event: RequestEvent, appUrl: string) => {
  const { kind, artistName, albumTitle, reason } = event;
  const url = `${appUrl.replace(/\/+$/, "")}/requests`;
  const subject =
    kind === "ready"
      ? `Ready: ${albumTitle} by ${artistName}`
      : albumTitle
        ? `Couldn't get ${albumTitle} by ${artistName}`
        : `Couldn't get anything by ${artistName}`;
  const what = albumTitle ? `${albumTitle} — ${artistName}` : artistName;
  const line = kind === "ready" ? `${what} is ready to play.` : `We couldn't get ${what}.${reason ? ` ${reason}.` : ""}`;
  const text = `${line}\n\n${url}`;
  const html = `<p>${escapeHtml(line)}</p><p><a href="${escapeHtml(url)}">Open Songarr</a></p>`;
  const push = {
    title: kind === "ready" ? "Ready to play" : "Request failed",
    body: kind === "failed" && reason ? `${what} · ${reason}` : what,
    url: "/requests" // relative: sw.js resolves it against the origin the app is installed from
  };
  return { subject, text, html, push };
};

export const notifyRequestEvent = async (event: RequestEvent): Promise<void> => {
  let message: ReturnType<typeof buildNotificationMessage>;
  try {
    const config = await getRuntimeConfig();
    message = buildNotificationMessage(event, config.appUrl);
    const user = await prisma.user.findUnique({ where: { id: event.userId }, select: { email: true } });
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
