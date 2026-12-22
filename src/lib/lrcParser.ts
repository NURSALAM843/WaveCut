export interface ParsedLrcLine {
  text: string;
  time: number;
}

const TIMESTAMP_TAG_RE = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_TAG_RE = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const METADATA_TAG_RE = /^\[(ti|ar|al|by|re|ve|length):.*\]$/i;

/**
 * Strips file extension and common YouTube/audio noise tokens so LRCLIB
 * searches match the actual song title and artist more accurately.
 */
export function cleanTrackQuery(rawTitle: string): string {
  const withoutExt = rawTitle.replace(/\.[a-z0-9]{2,5}$/i, "");
  const withoutBrackets = withoutExt
    .replace(
      /\s*[\(\[][^)\]]*(official|music\s*video|lyric|lyrics|audio|mv|hd|4k|visualizer|remaster|live|clip|version|edit|feat\.?|ft\.?)[^)\]]*[\)\]]/gi,
      " "
    )
    .replace(/[\(\[][^\)\]]*[\)\]]/g, " ");

  return withoutBrackets
    .replace(/[_]+/g, " ")
    .replace(/\s+-\s+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function hasLrcTimestamps(text: string): boolean {
  TIMESTAMP_TAG_RE.lastIndex = 0;
  return TIMESTAMP_TAG_RE.test(text);
}

/**
 * Parses standard LRC formatted text into sorted { time, text } items.
 * Supports multiple timestamps per line and [offset:ms] tags.
 */
export function parseLrcToLines(lrcText: string): ParsedLrcLine[] {
  const rawLines = lrcText.split(/\r?\n/);
  let offsetSeconds = 0;
  const parsed: ParsedLrcLine[] = [];

  for (const raw of rawLines) {
    const line = raw.trim();
    if (!line) continue;

    const offsetMatch = line.match(OFFSET_TAG_RE);
    if (offsetMatch) {
      offsetSeconds = Number(offsetMatch[1]) / 1000;
      continue;
    }

    if (METADATA_TAG_RE.test(line)) {
      continue;
    }

    const timestamps: number[] = [];
    TIMESTAMP_TAG_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = TIMESTAMP_TAG_RE.exec(line)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracRaw = match[3] ?? "0";
      const frac =
        fracRaw.length === 1
          ? Number(fracRaw) / 10
          : fracRaw.length === 2
            ? Number(fracRaw) / 100
            : Number(fracRaw) / 1000;
      const total = mins * 60 + secs + frac;
      if (Number.isFinite(total) && total >= 0) {
        timestamps.push(total);
      }
    }

    if (timestamps.length === 0) continue;

    const text = line.replace(TIMESTAMP_TAG_RE, "").trim();
    if (!text) continue;

    for (const ts of timestamps) {
      const adjusted = Math.max(0, ts + offsetSeconds);
      parsed.push({
        time: Number(adjusted.toFixed(3)),
        text,
      });
    }
  }

  return parsed.sort((a, b) => a.time - b.time);
}
