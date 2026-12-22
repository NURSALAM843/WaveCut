export function clampTime(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}

/**
 * Formats seconds into mm:ss.cc (centiseconds) for UI timecode display.
 */
export function formatTimeDisplay(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const totalCentiseconds = Math.round(safe * 100);
  const centiseconds = totalCentiseconds % 100;
  const totalSeconds = Math.floor(totalCentiseconds / 100);
  const secs = totalSeconds % 60;
  const mins = Math.floor(totalSeconds / 60);

  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(
    centiseconds
  ).padStart(2, "0")}`;
}

/**
 * Formats seconds into LRC timestamp tag [mm:ss.cc].
 */
export function formatLrcTime(seconds: number): string {
  return `[${formatTimeDisplay(seconds)}]`;
}

/**
 * Formats seconds into Enhanced LRC word timestamp tag <mm:ss.cc>.
 */
export function formatEnhancedLrcWordTime(seconds: number): string {
  return `<${formatTimeDisplay(seconds)}>`;
}

/**
 * Formats seconds into SRT timestamp hh:mm:ss,mmm.
 */
export function formatSrtTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalSeconds = Math.floor(totalMs / 1000);
  const secs = totalSeconds % 60;
  const totalMins = Math.floor(totalSeconds / 60);
  const mins = totalMins % 60;
  const hours = Math.floor(totalMins / 60);

  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(
    secs
  ).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

/**
 * Formats seconds into WebVTT timestamp hh:mm:ss.mmm.
 */
export function formatVttTime(seconds: number): string {
  return formatSrtTime(seconds).replace(",", ".");
}

/**
 * Formats seconds into ASS/SSA timestamp h:mm:ss.cc.
 */
export function formatAssTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const totalCs = Math.round(safe * 100);
  const cs = totalCs % 100;
  const totalSeconds = Math.floor(totalCs / 100);
  const secs = totalSeconds % 60;
  const totalMins = Math.floor(totalSeconds / 60);
  const mins = totalMins % 60;
  const hours = Math.floor(totalMins / 60);

  return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(
    cs
  ).padStart(2, "0")}`;
}

/**
 * Parses decimal seconds ("12.5", "0", "95,25") or mm:ss / mm:ss.ms / hh:mm:ss.ms.
 * Returns null for empty, negative, or invalid input.
 */
export function parseTimeInput(raw: string): number | null {
  const cleaned = raw.trim().replace(",", ".");
  if (!cleaned) return null;

  if (!cleaned.includes(":")) {
    if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
    const value = Number(cleaned);
    return Number.isFinite(value) && value >= 0 ? value : null;
  }

  const parts = cleaned.split(":");
  if (parts.length < 2 || parts.length > 3) return null;

  const last = parts[parts.length - 1];
  if (!/^\d+(\.\d+)?$/.test(last)) return null;

  const rest = parts.slice(0, -1);
  if (rest.some((part) => !/^\d+$/.test(part))) return null;

  const secs = Number(last);
  if (secs >= 60) return null;

  if (parts.length === 2) {
    const mins = Number(parts[0]);
    const total = mins * 60 + secs;
    return Number.isFinite(total) && total >= 0 ? total : null;
  }

  const hours = Number(parts[0]);
  const mins = Number(parts[1]);
  if (mins >= 60) return null;
  const total = hours * 3600 + mins * 60 + secs;
  return Number.isFinite(total) && total >= 0 ? total : null;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}
