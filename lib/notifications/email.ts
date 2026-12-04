import nodemailer from "nodemailer";
import type { RuntimeConfig } from "@/lib/settings/store";

export const isEmailConfigured = (config: RuntimeConfig): boolean =>
  Boolean(config.smtpHost && config.smtpPort && config.smtpFrom);

export const sendEmail = async (
  config: RuntimeConfig,
  message: { to: string; subject: string; text: string; html: string }
): Promise<void> => {
  const transport = nodemailer.createTransport({
    host: config.smtpHost ?? undefined,
    port: config.smtpPort ?? undefined,
    secure: config.smtpPort === 465,
    auth: config.smtpUsername ? { user: config.smtpUsername, pass: config.smtpPassword ?? "" } : undefined
  });
  await transport.sendMail({ from: config.smtpFrom ?? undefined, ...message });
};
