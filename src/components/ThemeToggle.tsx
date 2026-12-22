"use client";

import * as React from "react";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";

function subscribeToTheme(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const observer = new MutationObserver(callback);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  return () => observer.disconnect();
}

function getIsDarkSnapshot(): boolean {
  if (typeof document === "undefined") return true;
  return document.documentElement.classList.contains("dark");
}

function getServerSnapshot(): boolean {
  return true;
}

export function ThemeToggle() {
  const isDark = React.useSyncExternalStore(
    subscribeToTheme,
    getIsDarkSnapshot,
    getServerSnapshot
  );

  const handleToggle = () => {
    const nextDark = !document.documentElement.classList.contains("dark");
    if (nextDark) {
      document.documentElement.classList.add("dark");
      localStorage.setItem("wavecut-theme", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("wavecut-theme", "light");
    }
  };

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={handleToggle}
      aria-label={isDark ? "Ubah ke tema terang" : "Ubah ke tema gelap"}
      className="min-h-11 px-3 gap-2"
    >
      {!isDark ? (
        <>
          <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Mode Gelap</span>
        </>
      ) : (
        <>
          <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Mode Terang</span>
        </>
      )}
    </Button>
  );
}
