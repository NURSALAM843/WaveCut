"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, Download, Scissors } from "lucide-react";
import { useAudioStore } from "@/store/useAudioStore";
import { formatTimeDisplay } from "@/lib/time";
import { BrandLogo } from "@/components/BrandLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/", label: "Potong Lagu", icon: Scissors },
  { href: "/youtube", label: "Download YouTube", icon: Download },
] as const;

export function StudioHeader() {
  const pathname = usePathname();
  const audioFile = useAudioStore((s) => s.audioFile);
  const title = useAudioStore((s) => s.title);
  const isPlaying = useAudioStore((s) => s.isPlaying);
  const startTime = useAudioStore((s) => s.startTime);
  const endTime = useAudioStore((s) => s.endTime);
  const lastSavedAt = useAudioStore((s) => s.lastSavedAt);

  const clipDuration = Math.max(0, endTime - startTime);

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-2 px-4 py-2.5 sm:px-6 md:flex-row md:items-center md:justify-between md:gap-4">
        <div className="flex items-center justify-between gap-3 md:justify-start md:shrink-0">
          <Link
            href="/"
            className="inline-flex items-center rounded-md focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
            aria-label="WaveCut beranda"
          >
            <BrandLogo size="md" showWordmark showSubtitle className="shrink-0" />
          </Link>

          <div className="md:hidden">
            <ThemeToggle />
          </div>
        </div>

        <nav
          aria-label="Menu utama"
          className="grid grid-cols-2 gap-1.5 rounded-md border border-border bg-muted p-1 md:flex md:items-center md:gap-1 md:shrink-0"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "flex min-h-11 md:min-h-10 items-center justify-center gap-2 rounded-sm px-3 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors border",
                  isActive
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-transparent text-foreground border-transparent hover:bg-card hover:border-border"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="hidden md:flex items-center gap-2.5 min-w-0 justify-end">
          {audioFile && lastSavedAt !== null && (
            <span
              className="hidden lg:inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground shrink-0"
              title="Proyek tersimpan otomatis di browser (IndexedDB)"
            >
              <Check className="h-3.5 w-3.5 text-accent-text" aria-hidden="true" />
              <span>Tersimpan</span>
            </span>
          )}

          {audioFile && (
            <Link
              href="/"
              className="hidden xl:flex min-w-0 max-w-xs items-center gap-2 rounded-md border border-border bg-deck px-3 py-1.5 text-xs hover:border-primary transition-colors"
              title={`Buka ${title} di Potong Lagu`}
            >
              {isPlaying && (
                <span
                  aria-label="Audio sedang diputar"
                  className="h-2 w-2 shrink-0 rounded-full bg-primary"
                />
              )}
              <span className="truncate font-medium text-foreground">{title}</span>
              <span className="h-3.5 w-px shrink-0 bg-border" aria-hidden="true" />
              <span className="shrink-0 font-mono tabular-nums font-semibold text-accent-text">
                {formatTimeDisplay(clipDuration)}
              </span>
            </Link>
          )}

          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
