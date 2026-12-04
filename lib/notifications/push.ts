import { generateVAPIDKeys, sendNotification } from "web-push";
import { prisma } from "@/lib/db/prisma";
import { decryptText, encryptText } from "@/lib/crypto/secrets";
import { ensureAppConfig } from "@/lib/runtime/app-config";
import { getRuntimeConfig } from "@/lib/settings/store";

const FALLBACK_SUBJECT = "https://github.com/benjmarr/songarr";

const getVapidKeys = async () => {
  let cfg = await ensureAppConfig();
  if (!cfg.vapidPublicKey || !cfg.vapidPrivateKeyEncrypted) {
    const keys = generateVAPIDKeys();
    // Only the first writer wins; everyone then reads the stored pair.
    await prisma.appConfig.updateMany({
      where: { id: 1, vapidPublicKey: null },
      data: { vapidPublicKey: keys.publicKey, vapidPrivateKeyEncrypted: await encryptText(keys.privateKey) }
    });
    cfg = await prisma.appConfig.findUniqueOrThrow({ where: { id: 1 } });
  }
  return { publicKey: cfg.vapidPublicKey!, privateKey: await decryptText(cfg.vapidPrivateKeyEncrypted!) };
};

export const getVapidPublicKey = async (): Promise<string> => (await getVapidKeys()).publicKey;

export const sendPushToUser = async (
  userId: string,
  payload: { title: string; body: string; url: string }
): Promise<void> => {
  const subs = await prisma.pushSubscription.findMany({ where: { userId } });
  if (subs.length === 0) return;

  const [{ publicKey, privateKey }, config] = await Promise.all([getVapidKeys(), getRuntimeConfig()]);
  const vapidDetails = {
    subject: config.appUrl.startsWith("https://") ? config.appUrl : FALLBACK_SUBJECT,
    publicKey,
    privateKey
  };
  const body = JSON.stringify(payload);

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          body,
          { vapidDetails, timeout: 10_000 }
        );
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await prisma.pushSubscription.delete({ where: { endpoint: sub.endpoint } }).catch(() => {});
        } else {
          console.error("Push send failed", error);
        }
      }
    })
  );
};
