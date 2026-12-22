import type { LyricLine, LyricWord, SyncedLyricItem } from "@/types/audio";
import {
  formatAssTime,
  formatEnhancedLrcWordTime,
  formatLrcTime,
  formatSrtTime,
  formatVttTime,
} from "@/lib/time";

export interface ComputeExportLyricsParams {
  lyrics: LyricLine[];
  startTime: number;
  endTime: number;
  autoAdjust: boolean;
  excludeOutsideTrim?: boolean;
  playbackSpeed?: number;
  includeWordTimings?: boolean;
}

export function buildProportionalWords(
  text: string,
  lineStart: number,
  lineEnd: number
): LyricWord[] {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return [];

  const safeStart = Math.max(0, lineStart);
  const safeEnd = Math.max(safeStart + 0.4, lineEnd);
  const span = safeEnd - safeStart;
  const totalWeight = parts.reduce((sum, w) => sum + Math.max(1, w.length), 0);

  let cursor = safeStart;
  return parts.map((word, idx) => {
    const weight = Math.max(1, word.length) / totalWeight;
    const start = cursor;
    const end = idx === parts.length - 1 ? safeEnd : Math.min(safeEnd, start + span * weight);
    cursor = end;
    return {
      word,
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
    };
  });
}

export function computeExportLyrics({
  lyrics,
  startTime,
  endTime,
  autoAdjust,
  excludeOutsideTrim = false,
  playbackSpeed = 1,
  includeWordTimings = false,
}: ComputeExportLyricsParams): SyncedLyricItem[] {
  const safeSpeed = Number.isFinite(playbackSpeed) && playbackSpeed > 0 ? playbackSpeed : 1;

  const validLines = lyrics.filter(
    (line): line is LyricLine & { time: number } =>
      line.time !== null && Number.isFinite(line.time) && line.text.trim().length > 0
  );

  const filtered = excludeOutsideTrim
    ? validLines.filter((line) => line.time >= startTime - 0.001 && line.time <= endTime + 0.001)
    : validLines;

  const sorted = [...filtered].sort((a, b) => a.time - b.time);
  const rawClipDuration = Math.max(0, endTime - startTime);
  const scaledClipDuration = autoAdjust ? rawClipDuration / safeSpeed : endTime / safeSpeed;

  return sorted.map((line, idx) => {
    const baseTime = autoAdjust ? Math.max(0, line.time - startTime) : Math.max(0, line.time);
    const scaledStart = baseTime / safeSpeed;

    const nextLine = sorted[idx + 1];
    const nextBaseTime = nextLine
      ? autoAdjust
        ? Math.max(0, nextLine.time - startTime)
        : Math.max(0, nextLine.time)
      : null;
    const nextScaledStart = nextBaseTime !== null ? nextBaseTime / safeSpeed : null;

    const fallbackEnd =
      scaledClipDuration > scaledStart
        ? Math.min(scaledClipDuration, scaledStart + 3 / safeSpeed)
        : scaledStart + 3 / safeSpeed;
    const scaledEnd =
      nextScaledStart !== null && nextScaledStart > scaledStart
        ? nextScaledStart
        : Math.max(scaledStart + 0.5, fallbackEnd);

    const item: SyncedLyricItem = {
      time: Number(scaledStart.toFixed(3)),
      endTime: Number(scaledEnd.toFixed(3)),
      text: line.text.trim(),
    };

    if (includeWordTimings) {
      if (line.words && line.words.length > 0) {
        item.words = line.words.map((w) => {
          const wStartRaw = autoAdjust ? Math.max(0, w.start - startTime) : Math.max(0, w.start);
          const wEndRaw = autoAdjust ? Math.max(wStartRaw, w.end - startTime) : Math.max(wStartRaw, w.end);
          return {
            word: w.word,
            start: Number((wStartRaw / safeSpeed).toFixed(3)),
            end: Number((Math.max(wStartRaw + 0.05, wEndRaw) / safeSpeed).toFixed(3)),
          };
        });
      } else {
        item.words = buildProportionalWords(item.text, item.time, item.endTime ?? item.time + 2.5);
      }
    }

    return item;
  });
}

export function exportToLrc(
  items: SyncedLyricItem[],
  title?: string,
  includeWordTimings = false
): string {
  const header: string[] = [];
  if (title?.trim()) {
    header.push(`[ti:${title.trim()}]`);
  }
  const body = items.map((item) => {
    if (includeWordTimings && item.words && item.words.length > 0) {
      const enhanced = item.words
        .map((w) => `${formatEnhancedLrcWordTime(w.start)}${w.word}`)
        .join(" ");
      return `${formatLrcTime(item.time)}${enhanced}`;
    }
    return `${formatLrcTime(item.time)}${item.text}`;
  });
  return [...header, ...body].join("\n");
}

export function exportToSrt(items: SyncedLyricItem[], clipDuration: number): string {
  const safeClipDuration = Number.isFinite(clipDuration) && clipDuration > 0 ? clipDuration : 0;

  return items
    .map((item, idx) => {
      const start = item.time;
      const next = items[idx + 1]?.time;
      const fallbackEnd =
        safeClipDuration > start ? Math.min(safeClipDuration, start + 3) : start + 3;
      const end =
        item.endTime && item.endTime > start
          ? item.endTime
          : next !== undefined && next > start
            ? next
            : Math.max(start + 0.5, fallbackEnd);

      return `${idx + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${item.text}`;
    })
    .join("\n\n");
}

export function exportToVtt(items: SyncedLyricItem[], clipDuration: number): string {
  const safeClipDuration = Number.isFinite(clipDuration) && clipDuration > 0 ? clipDuration : 0;
  const cues = items.map((item, idx) => {
    const start = item.time;
    const next = items[idx + 1]?.time;
    const fallbackEnd =
      safeClipDuration > start ? Math.min(safeClipDuration, start + 3) : start + 3;
    const end =
      item.endTime && item.endTime > start
        ? item.endTime
        : next !== undefined && next > start
          ? next
          : Math.max(start + 0.5, fallbackEnd);

    return `${idx + 1}\n${formatVttTime(start)} --> ${formatVttTime(end)}\n${item.text}`;
  });

  return ["WEBVTT", "", ...cues].join("\n\n").replace(/\n{3,}/g, "\n\n");
}

export function exportToAss(
  items: SyncedLyricItem[],
  clipDuration: number,
  title?: string
): string {
  const safeClipDuration = Number.isFinite(clipDuration) && clipDuration > 0 ? clipDuration : 0;
  const header = [
    "[Script Info]",
    `Title: ${title?.trim() || "WaveCut Lyrics"}`,
    "ScriptType: v4.00+",
    "PlayResX: 1080",
    "PlayResY: 1920",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    "Style: Default,Plus Jakarta Sans,64,&H004AA5F5,&H00F6F4F3,&H00151211,&H80000000,1,0,0,0,100,100,0,0,1,3,1,2,60,60,240,1",
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const events = items.map((item, idx) => {
    const start = item.time;
    const next = items[idx + 1]?.time;
    const fallbackEnd =
      safeClipDuration > start ? Math.min(safeClipDuration, start + 3) : start + 3;
    const end =
      item.endTime && item.endTime > start
        ? item.endTime
        : next !== undefined && next > start
          ? next
          : Math.max(start + 0.5, fallbackEnd);

    const safeText = item.text.replace(/\r?\n/g, "\\N");
    let dialogueText = safeText;
    if (item.words && item.words.length > 0) {
      dialogueText = item.words
        .map((w) => {
          const durCs = Math.max(5, Math.round((w.end - w.start) * 100));
          return `{\\kf${durCs}}${w.word}`;
        })
        .join(" ");
    }

    return `Dialogue: 0,${formatAssTime(start)},${formatAssTime(end)},Default,,0,0,0,,${dialogueText}`;
  });

  return [...header, ...events].join("\n");
}

export function exportToJson(items: SyncedLyricItem[], includeWordTimings = false): string {
  if (includeWordTimings) {
    return JSON.stringify(
      items.map((item) => ({
        time: item.time,
        endTime: item.endTime ?? Number((item.time + 2.5).toFixed(3)),
        text: item.text,
        words: item.words ?? buildProportionalWords(item.text, item.time, item.endTime ?? item.time + 2.5),
      })),
      null,
      2
    );
  }
  return JSON.stringify(
    items.map((item) => ({
      time: item.time,
      text: item.text,
    })),
    null,
    2
  );
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadTextFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  downloadBlob(blob, filename);
}

/**
 * Returns the index of the lyric line currently active at currentTime.
 * Picks the line with the greatest timestamp <= currentTime + lookaheadSeconds.
 * Returns -1 when no timestamped line has started yet.
 */
export function findActiveLyricIndex(
  lyrics: LyricLine[],
  currentTime: number,
  lookaheadSeconds = 0.06
): number {
  if (!Number.isFinite(currentTime) || lyrics.length === 0) return -1;

  const threshold = Math.max(0, currentTime) + lookaheadSeconds;
  let bestIndex = -1;
  let bestTime = -1;

  for (let i = 0; i < lyrics.length; i++) {
    const t = lyrics[i].time;
    if (t === null || !Number.isFinite(t)) continue;
    if (t <= threshold && (t > bestTime || (t === bestTime && i > bestIndex))) {
      bestTime = t;
      bestIndex = i;
    }
  }

  return bestIndex;
}
