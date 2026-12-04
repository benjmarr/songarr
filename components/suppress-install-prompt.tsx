"use client";

import { useEffect } from "react";

// Chrome on Android offers an install banner once a manifest exists; the user asked for no prompts
export function SuppressInstallPrompt() {
  useEffect(() => {
    const suppress = (event: Event) => event.preventDefault();
    window.addEventListener("beforeinstallprompt", suppress);
    return () => window.removeEventListener("beforeinstallprompt", suppress);
  }, []);

  return null;
}
