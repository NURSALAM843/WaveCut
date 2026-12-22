import * as React from "react";
import { cn } from "@/lib/utils";

interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "error" | "success" | "warning" | "info";
}

export function Alert({ className, variant = "info", ...props }: AlertProps) {
  const variantClasses =
    variant === "error"
      ? "bg-error-bg text-error-text border-error-border"
      : variant === "success"
        ? "bg-success-bg text-success-text border-success-border"
        : variant === "warning"
          ? "bg-warning-bg text-warning-text border-warning-border"
          : "bg-muted text-foreground border-border";

  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2.5 rounded-md border px-3.5 py-3 text-sm leading-snug",
        variantClasses,
        className
      )}
      {...props}
    />
  );
}
