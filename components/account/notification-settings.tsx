"use client";

import { FormEvent, useState } from "react";
import { useToast } from "@/components/ui/toast-provider";
import type { TimeLimitRange } from "@/lib/notifications/time-limit";

type Props = {
  email: string | null;
  timeLimitValue: number;
  timeLimitUnit: "HOURS" | "DAYS";
  artistNotifyMode: "EVERY_ALBUM" | "FIRST_ALBUM" | "OFF";
  range: TimeLimitRange;
  emailAvailable: boolean;
};

export function NotificationSettings(props: Props) {
  const toast = useToast();
  const [email, setEmail] = useState(props.email ?? "");
  const [value, setValue] = useState(String(props.timeLimitValue));
  const [unit, setUnit] = useState(props.timeLimitUnit);
  const [mode, setMode] = useState(props.artistNotifyMode);
  const [saving, setSaving] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/account/notifications", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), timeLimitValue: Number(value), timeLimitUnit: unit, artistNotifyMode: mode })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "Couldn't save");
      toast.success("Saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-1">
        <label htmlFor="notify-email" className="text-sm font-medium text-text">Email for notifications</label>
        <input id="notify-email" type="email" className="field w-full" value={email} onChange={(e) => setEmail(e.target.value)} />
        {props.emailAvailable ? null : <p className="text-xs text-muted">Email isn&apos;t set up on this server yet</p>}
      </div>

      <div className="space-y-1">
        <label htmlFor="notify-limit" className="text-sm font-medium text-text">
          Tell me a request failed if it hasn&apos;t arrived within
        </label>
        <div className="flex gap-2">
          <input
            id="notify-limit" type="number" min={1} inputMode="numeric" className="field w-24"
            value={value} onChange={(e) => setValue(e.target.value)}
          />
          <select aria-label="Time unit" className="field" value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)}>
            <option value="HOURS">hours</option>
            <option value="DAYS">days</option>
          </select>
        </div>
        <p className="text-xs text-muted">Between {props.range.minHours} hours and {props.range.maxDays} days</p>
      </div>

      <div className="space-y-1">
        <label htmlFor="notify-artist" className="text-sm font-medium text-text">Artist requests</label>
        <select id="notify-artist" className="field w-full" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
          <option value="EVERY_ALBUM">Every album</option>
          <option value="FIRST_ALBUM">First album only</option>
          <option value="OFF">Off</option>
        </select>
      </div>

      <button type="submit" disabled={saving} className="btn-primary min-h-11">{saving ? "Saving..." : "Save"}</button>
    </form>
  );
}
