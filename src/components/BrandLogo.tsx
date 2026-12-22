import { cn } from "@/lib/utils";

type LogoSize = "sm" | "md" | "lg";

const SIZE_MAP: Record<LogoSize, number> = {
  sm: 24,
  md: 34,
  lg: 42,
};

interface BrandLogoProps {
  size?: LogoSize;
  showWordmark?: boolean;
  showSubtitle?: boolean;
  className?: string;
}

export function BrandLogo({
  size = "md",
  showWordmark = true,
  showSubtitle = false,
  className,
}: BrandLogoProps) {
  const px = SIZE_MAP[size];

  return (
    <span className={cn("inline-flex items-center gap-2.5 min-w-0", className)}>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 64 64"
        width={px}
        height={px}
        fill="none"
        className="shrink-0"
        aria-hidden={showWordmark ? true : undefined}
        role={showWordmark ? undefined : "img"}
        aria-label={showWordmark ? undefined : "WaveCut"}
      >
        <rect
          x="2"
          y="2"
          width="60"
          height="60"
          rx="14"
          fill="#14161B"
          stroke="#343A47"
          strokeWidth="1.5"
        />
        <rect x="9" y="24" width="4" height="16" rx="2" fill="#F3F4F6" />
        <rect x="16" y="17" width="4" height="30" rx="2" fill="#F3F4F6" />
        <rect x="23" y="21" width="4" height="22" rx="2" fill="#F3F4F6" />
        <rect x="30.75" y="15" width="2.5" height="38" rx="1.25" fill="#F5A54A" />
        <path d="M27.2 10.5H36.8L32 16.2L27.2 10.5Z" fill="#F5A54A" />
        <rect x="37" y="15.5" width="4" height="33" rx="2" fill="#F5A54A" />
        <rect x="44" y="20" width="4" height="24" rx="2" fill="#E88D2A" />
        <rect x="51" y="25" width="4" height="14" rx="2" fill="#E88D2A" />
      </svg>

      {showWordmark && (
        <span className="flex flex-col leading-none min-w-0">
          <span
            className={cn(
              "font-bold tracking-tight text-foreground",
              size === "sm" && "text-sm",
              size === "md" && "text-lg",
              size === "lg" && "text-xl"
            )}
          >
            Wave<span className="text-accent-text">Cut</span>
          </span>
          {showSubtitle && (
            <span className="mt-0.5 hidden sm:block text-[11px] font-normal text-muted-foreground">
              Audio Trimmer &amp; Lyric Sync
            </span>
          )}
        </span>
      )}
    </span>
  );
}
