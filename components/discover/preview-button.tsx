"use client";

import { useEffect, useRef, useState } from "react";

// Only one preview plays at a time across the page
let playing: HTMLAudioElement | null = null;

export function PreviewButton({ src, title }: { src: string; title: string }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => () => audio.current?.pause(), []);

  const toggle = async () => {
    if (!audio.current) {
      audio.current = new Audio(src);
      audio.current.addEventListener("pause", () => setIsPlaying(false));
      audio.current.addEventListener("ended", () => setIsPlaying(false));
    }
    if (isPlaying) {
      audio.current.pause();
      return;
    }
    if (playing && playing !== audio.current) playing.pause();
    playing = audio.current;
    setIsPlaying(true);
    try {
      await audio.current.play();
    } catch {
      setIsPlaying(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void toggle()}
      aria-label={`${isPlaying ? "Pause" : "Play"} preview of ${title}`}
      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-accent hover:bg-[var(--hover-bg)]"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
        {isPlaying ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5.5v13l10.5-6.5z" />}
      </svg>
    </button>
  );
}
