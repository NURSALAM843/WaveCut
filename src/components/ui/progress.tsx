import * as React from "react";
import { cn } from "@/lib/utils";

export interface ProgressProps {
  value: number;
  label?: string;
  className?: string;
}

export function Progress({ value, label, className }: ProgressProps) {
  const clamped = Math.min(Math.max(Math.round(value), 0), 100);
  return (
    <div
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label ?? "Progres pemrosesan"}
      className={cn(
        "h-2.5 w-full overflow-hidden rounded-sm border border-border bg-muted",
        className
      )}
    >
      <div
        className="h-full bg-primary transition-all duration-150"
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}
