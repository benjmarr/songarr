"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/components/ui/toast-provider";

type State = "loading" | "unsupported" | "needs-install" | "denied" | "off" | "on";

const isApple = () =>
  /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const toKey = (b64url: string) => {
  const raw = atob(b64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(b64url.length / 4) * 4, "="));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

const send = (method: string, body?: unknown) =>
  fetch("/api/notifications/push", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const note = "text-sm text-muted";
const btn = "btn-primary min-h-11";

export function PushToggle() {
  const toast = useToast();
  const [state, setState] = useState<State>("loading");

  useEffect(() => {
    (async () => {
      // iOS Safari only exposes push APIs inside Home Screen apps, so check this first.
      if (isApple() && !window.matchMedia("(display-mode: standalone)").matches) return setState("needs-install");
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || typeof Notification === "undefined") {
        return setState("unsupported");
      }
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (!sub) return setState("off");
      // Re-register so the server's record belongs to whoever is signed in now.
      const { endpoint, keys } = sub.toJSON();
      setState((await send("POST", { endpoint, keys })).ok ? "on" : "off");
    })().catch(() => setState("off"));
  }, []);

  const turnOn = async () => {
    try {
      if ((await Notification.requestPermission()) !== "granted") return setState("denied");
      const keyRes = await fetch("/api/notifications/push");
      if (!keyRes.ok) throw new Error();
      const { publicKey } = await keyRes.json();
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(publicKey) });
      const { endpoint, keys } = sub.toJSON();
      if (!(await send("POST", { endpoint, keys })).ok) {
        await sub.unsubscribe();
        throw new Error();
      }
      setState("on");
    } catch {
      toast.error("Couldn't turn on notifications");
    }
  };

  const turnOff = async () => {
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await send("DELETE", { endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setState("off");
    } catch {
      toast.error("Couldn't turn off notifications");
    }
  };

  if (state === "loading") return null;
  if (state === "unsupported") return <p className={note}>This browser can&apos;t show notifications</p>;
  if (state === "needs-install") {
    return <p className={note}>Add Songarr to your Home Screen first (Share → Add to Home Screen), then open it from there to turn on notifications.</p>;
  }
  if (state === "denied") return <p className={note}>Notifications are blocked for Songarr in this browser&apos;s settings.</p>;
  if (state === "on") {
    return (
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-text">Notifications are on for this device</p>
        <button type="button" onClick={turnOff} className={btn}>Turn off</button>
      </div>
    );
  }
  return <button type="button" onClick={turnOn} className={btn}>Turn on phone notifications</button>;
}
