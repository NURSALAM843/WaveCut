import type { CanvasAspectRatio, CanvasThemeId, SyncedLyricItem } from "@/types/audio";
import { formatTimeDisplay } from "@/lib/time";

export const CANVAS_DIMENSIONS: Record<CanvasAspectRatio, { width: number; height: number }> = {
  "9:16": { width: 540, height: 960 },
  "1:1": { width: 720, height: 720 },
  "16:9": { width: 960, height: 540 },
};

interface CanvasPalette {
  bg: string;
  panel: string;
  text: string;
  muted: string;
  accent: string;
  border: string;
  trackBg: string;
}

export const CANVAS_THEMES: Record<CanvasThemeId, { label: string; palette: CanvasPalette }> = {
  "studio-dark": {
    label: "Gelap Studio",
    palette: {
      bg: "#111215",
      panel: "#17191E",
      text: "#F3F4F6",
      muted: "#7E8699",
      accent: "#F5A54A",
      border: "#2D323E",
      trackBg: "#252933",
    },
  },
  "copper-warm": {
    label: "Tembaga Hangat",
    palette: {
      bg: "#1A1410",
      panel: "#261C15",
      text: "#FDF4E7",
      muted: "#A68C73",
      accent: "#F5A54A",
      border: "#4A3525",
      trackBg: "#38281D",
    },
  },
  "paper-light": {
    label: "Kertas Terang",
    palette: {
      bg: "#F5F2EB",
      panel: "#FFFFFF",
      text: "#17191E",
      muted: "#6B7280",
      accent: "#B45309",
      border: "#D8D3C8",
      trackBg: "#DFDBD0",
    },
  },
};

function wrapWords(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[][] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[][] = [];
  let current: string[] = [];

  for (const word of words) {
    const candidate = [...current, word].join(" ");
    if (ctx.measureText(candidate).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = [word];
    } else {
      current.push(word);
    }
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

export interface DrawLyricFrameOptions {
  width: number;
  height: number;
  title: string;
  currentTime: number;
  duration: number;
  items: SyncedLyricItem[];
  theme: CanvasThemeId;
}

export function drawLyricCanvasFrame(
  ctx: CanvasRenderingContext2D,
  { width, height, title, currentTime, duration, items, theme }: DrawLyricFrameOptions
): void {
  const palette = CANVAS_THEMES[theme].palette;
  const padX = Math.round(width * 0.08);
  const padY = Math.round(height * 0.08);
  const maxTextWidth = width - padX * 2;
  const isPortrait = height > width;

  // Base background
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle top copper rule matching WaveCut studio faceplate
  ctx.fillStyle = palette.accent;
  ctx.fillRect(0, 0, width, 4);

  // Inner studio frame
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(padX * 0.45, padY * 0.5, width - padX * 0.9, height - padY);

  // Find active lyric item at currentTime
  let activeIdx = -1;
  for (let i = 0; i < items.length; i++) {
    if (items[i].time <= currentTime + 0.05) {
      activeIdx = i;
    } else {
      break;
    }
  }
  const prevItem = activeIdx > 0 ? items[activeIdx - 1] : null;
  const activeItem = activeIdx >= 0 ? items[activeIdx] : null;
  const nextItem = activeIdx + 1 < items.length ? items[activeIdx + 1] : items[0] ?? null;

  // Top metadata header
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.fillStyle = palette.muted;
  ctx.font = `600 ${Math.round(isPortrait ? 15 : 16)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const truncatedTitle = title.length > 34 ? `${title.slice(0, 33)}...` : title || "WaveCut Clip";
  ctx.fillText(truncatedTitle, padX, padY);

  ctx.textAlign = "right";
  ctx.fillStyle = palette.accent;
  ctx.font = `600 ${Math.round(isPortrait ? 15 : 16)}px "IBM Plex Mono", ui-monospace, monospace`;
  ctx.fillText(formatTimeDisplay(currentTime), width - padX, padY);

  const centerY = height * 0.5;
  const mainFontSize = Math.round(isPortrait ? 34 : height < 600 ? 32 : 36);
  const sideFontSize = Math.round(mainFontSize * 0.56);
  const lineHeight = Math.round(mainFontSize * 1.32);

  // Active line with word-level karaoke highlight
  ctx.textBaseline = "middle";
  if (activeItem) {
    ctx.font = `700 ${mainFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const wrappedLines = wrapWords(ctx, activeItem.text, maxTextWidth);
    const totalBlockHeight = wrappedLines.length * lineHeight;
    const startY = centerY - totalBlockHeight / 2 + lineHeight / 2;

    const wordsTiming = activeItem.words ?? [];
    let flatWordIdx = 0;

    wrappedLines.forEach((lineWords, rowIdx) => {
      const fullLineStr = lineWords.join(" ");
      const fullWidth = ctx.measureText(fullLineStr).width;
      let cursorX = (width - fullWidth) / 2;
      const y = startY + rowIdx * lineHeight;

      ctx.textAlign = "left";
      lineWords.forEach((word, wIdx) => {
        const wTiming = wordsTiming[flatWordIdx];
        const isLit = wTiming
          ? currentTime >= wTiming.start - 0.04
          : currentTime >= activeItem.time;
        ctx.fillStyle = isLit ? palette.accent : palette.text;
        ctx.fillText(word, cursorX, y);
        const spaceWidth = wIdx < lineWords.length - 1 ? ctx.measureText(" ").width : 0;
        cursorX += ctx.measureText(word).width + spaceWidth;
        flatWordIdx++;
      });
    });

    // Previous line
    if (prevItem) {
      ctx.textAlign = "center";
      ctx.fillStyle = palette.muted;
      ctx.font = `500 ${sideFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.globalAlpha = 0.6;
      const prevY = startY - lineHeight * 1.15;
      const prevLabel =
        prevItem.text.length > 42 ? `${prevItem.text.slice(0, 41)}...` : prevItem.text;
      ctx.fillText(prevLabel, width / 2, prevY, maxTextWidth);
      ctx.globalAlpha = 1;
    }

    // Next line
    if (nextItem && nextItem !== activeItem) {
      ctx.textAlign = "center";
      ctx.fillStyle = palette.muted;
      ctx.font = `500 ${sideFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.globalAlpha = 0.72;
      const nextY = startY + totalBlockHeight + lineHeight * 0.25;
      const nextLabel =
        nextItem.text.length > 42 ? `${nextItem.text.slice(0, 41)}...` : nextItem.text;
      ctx.fillText(nextLabel, width / 2, nextY, maxTextWidth);
      ctx.globalAlpha = 1;
    }
  } else {
    ctx.textAlign = "center";
    ctx.fillStyle = palette.muted;
    ctx.font = `600 ${Math.round(mainFontSize * 0.7)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const waitingText = nextItem ? nextItem.text : "Tambahkan lirik bertimestamp";
    ctx.fillText(waitingText, width / 2, centerY, maxTextWidth);
  }

  // Bottom progress bar
  const barY = height - padY - 12;
  const barHeight = 6;
  const progress = duration > 0 ? Math.min(Math.max(currentTime / duration, 0), 1) : 0;

  ctx.fillStyle = palette.trackBg;
  ctx.fillRect(padX, barY, maxTextWidth, barHeight);
  ctx.fillStyle = palette.accent;
  ctx.fillRect(padX, barY, maxTextWidth * progress, barHeight);

  // Brand footer tag
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillStyle = palette.muted;
  ctx.font = `600 12px "IBM Plex Mono", ui-monospace, monospace`;
  ctx.fillText("WaveCut", width / 2, height - padY * 0.62);
}
