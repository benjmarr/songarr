"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { IconLogout } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast-provider";

const DEFAULT_LOGOUT_ERROR = "Could not log out. Please refresh and try again.";

const getLogoutError = async (response: Response): Promise<string> => {
  try {
    const payload = (await response.json()) as { error?: string };
    return payload.error ?? DEFAULT_LOGOUT_ERROR;
  } catch {
    return DEFAULT_LOGOUT_ERROR;
  }
};

type Props = {
  /** Shown in words beside the icon (the Account page); the header keeps the icon-only button */
  label?: string;
};

export function LogoutButton({ label }: Props = {}) {
  const router = useRouter();
  const toast = useToast();
  const [loading, setLoading] = useState(false);

  const onLogout = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store"
      });

      if (!response.ok) {
        toast.error(await getLogoutError(response), "Logout");
        setLoading(false);
        return;
      }

      router.replace("/login");
      router.refresh();
    } catch {
      toast.error(DEFAULT_LOGOUT_ERROR, "Logout");
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={onLogout}
      disabled={loading}
      className={`inline-flex items-center justify-center rounded-lg ${label ? "min-h-11 gap-2 px-4 text-sm font-medium" : "h-8 w-8"}  border border-[color:color-mix(in_srgb,var(--danger)_35%,transparent)] bg-[linear-gradient(135deg,color-mix(in_srgb,var(--danger)_14%,transparent)_0%,color-mix(in_srgb,var(--danger)_8%,transparent)_100%)] text-[var(--danger)] transition-colors hover:border-[color:color-mix(in_srgb,var(--danger)_60%,transparent)] hover:bg-[linear-gradient(135deg,color-mix(in_srgb,var(--danger)_18%,transparent)_0%,color-mix(in_srgb,var(--danger)_12%,transparent)_100%)] hover:text-[var(--danger-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--danger)] disabled:cursor-not-allowed disabled:opacity-60`}
      aria-label={label ?? "Log out"}
      title={loading ? "Logging out..." : (label ?? "Log out")}
    >
      <IconLogout className="h-4 w-4" />
      {label ? <span>{loading ? "Signing out..." : label}</span> : <span className="sr-only">{loading ? "Logging out" : "Log out"}</span>}
    </button>
  );
}
