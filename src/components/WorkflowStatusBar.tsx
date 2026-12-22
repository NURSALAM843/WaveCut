"use client";

import { CheckCircle2, Circle } from "lucide-react";
import { useAudioStore } from "@/store/useAudioStore";
import { formatTimeDisplay } from "@/lib/time";
import { cn } from "@/lib/utils";

export function WorkflowStatusBar() {
  const audioFile = useAudioStore((s) => s.audioFile);
  const startTime = useAudioStore((s) => s.startTime);
  const endTime = useAudioStore((s) => s.endTime);
  const includeLyrics = useAudioStore((s) => s.includeLyrics);
  const lyrics = useAudioStore((s) => s.lyrics);

  const hasAudio = Boolean(audioFile);
  const clipDuration = Math.max(0, endTime - startTime);
  const syncedCount = lyrics.filter((line) => line.time !== null).length;

  const steps = [
    {
      label: "Sumber Audio",
      detail: hasAudio ? "Siap" : "Menunggu berkas",
      done: hasAudio,
    },
    {
      label: "Rentang Potong",
      detail: hasAudio ? formatTimeDisplay(clipDuration) : "Belum diatur",
      done: hasAudio && clipDuration >= 0.2,
    },
    {
      label: "Lirik",
      detail: includeLyrics ? `${syncedCount}/${lyrics.length} baris` : "Nonaktif",
      done: includeLyrics && syncedCount > 0,
    },
    {
      label: "Ekspor",
      detail: hasAudio ? "Siap unduh" : "Menunggu audio",
      done: hasAudio && clipDuration >= 0.2,
    },
  ];

  return (
    <ol
      aria-label="Status alur kerja"
      className="grid grid-cols-2 gap-2 pt-2 sm:grid-cols-4 lg:grid-cols-2"
    >
      {steps.map((step) => (
        <li
          key={step.label}
          className={cn(
            "flex items-center gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors",
            step.done
              ? "border-border bg-card text-foreground"
              : "border-border/70 bg-muted/50 text-muted-foreground"
          )}
        >
          {step.done ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-accent-text" aria-hidden="true" />
          ) : (
            <Circle className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
          <div className="min-w-0 leading-tight">
            <span className="block font-medium truncate">{step.label}</span>
            <span className="block font-mono tabular-nums text-[11px] text-muted-foreground truncate">
              {step.detail}
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}
