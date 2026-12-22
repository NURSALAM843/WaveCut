import type { LyricWord } from "@/types/audio";

export interface AsrChunk {
  text: string;
  start: number;
  end: number;
}

export interface AlignedLineResult {
  text: string;
  time: number;
  confidence: "matched" | "interpolated";
  words: LyricWord[];
}

interface TimedToken {
  word: string;
  start: number;
  end: number;
}

function normalizeToken(token: string): string {
  return token
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }

  return prev[b.length];
}

function tokenSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen <= 2) return 0;
  const dist = levenshtein(a, b);
  const sim = 1 - dist / maxLen;
  return sim >= 0.65 ? sim : 0;
}

function expandChunksToTokens(chunks: AsrChunk[]): TimedToken[] {
  const tokens: TimedToken[] = [];

  for (const chunk of chunks) {
    const start = Number.isFinite(chunk.start) ? Math.max(0, chunk.start) : 0;
    const end = Number.isFinite(chunk.end) && chunk.end > start ? chunk.end : start + 0.4;
    const span = end - start;

    const rawWords = chunk.text
      .split(/\s+/)
      .map((w) => ({ raw: w, norm: normalizeToken(w) }))
      .filter((w) => w.norm.length > 0);

    if (rawWords.length === 0) continue;

    if (rawWords.length === 1) {
      tokens.push({ word: rawWords[0].norm, start, end });
      continue;
    }

    const totalChars = rawWords.reduce((sum, w) => sum + Math.max(1, w.norm.length), 0);
    let cursor = start;
    for (let i = 0; i < rawWords.length; i++) {
      const weight = Math.max(1, rawWords[i].norm.length) / totalChars;
      const wStart = cursor;
      const wEnd = i === rawWords.length - 1 ? end : Math.min(end, wStart + span * weight);
      tokens.push({ word: rawWords[i].norm, start: wStart, end: wEnd });
      cursor = wEnd;
    }
  }

  return tokens;
}

function distributeWords(text: string, lineStart: number, lineEnd: number): LyricWord[] {
  const rawWords = text.trim().split(/\s+/).filter(Boolean);
  if (rawWords.length === 0) return [];
  const safeStart = Math.max(0, lineStart);
  const safeEnd = Math.max(safeStart + 0.4, lineEnd);
  const span = safeEnd - safeStart;
  const totalWeight = rawWords.reduce((sum, w) => sum + Math.max(1, w.length), 0);
  let cursor = safeStart;
  return rawWords.map((word, idx) => {
    const start = cursor;
    const end =
      idx === rawWords.length - 1
        ? safeEnd
        : Math.min(safeEnd, start + (span * Math.max(1, word.length)) / totalWeight);
    cursor = end;
    return {
      word,
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
    };
  });
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Monotonically aligns user-provided lyric lines onto ASR chunks returned by
 * Whisper (either word-level or segment-level). Also attaches word-level
 * karaoke timings for each resulting line.
 */
export function alignLyricsToChunks(params: {
  userLines: string[];
  chunks: AsrChunk[];
  clipStartTime: number;
  clipEndTime: number;
}): AlignedLineResult[] {
  const lines = params.userLines.map((l) => l.trim()).filter((l) => l.length > 0);
  if (lines.length === 0) return [];

  const minTime = Math.max(0, params.clipStartTime);
  const maxTime =
    params.clipEndTime > minTime
      ? params.clipEndTime
      : minTime + Math.max(1, lines.length * 2.5);

  const tokens = expandChunksToTokens(params.chunks);

  if (tokens.length === 0) {
    const step = (maxTime - minTime) / lines.length;
    return lines.map((text, idx) => {
      const start = Number((minTime + idx * step).toFixed(3));
      const end = Number((minTime + (idx + 1) * step).toFixed(3));
      return {
        text,
        time: start,
        confidence: "interpolated",
        words: distributeWords(text, start, end),
      };
    });
  }

  const matchedRanges: Array<{ start: number; end: number } | null> = new Array(lines.length).fill(null);
  let searchFrom = 0;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const lineWords = lines[lineIdx]
      .split(/\s+/)
      .map(normalizeToken)
      .filter((w) => w.length > 0);

    if (lineWords.length === 0) continue;

    const remainingLines = Math.max(1, lines.length - lineIdx);
    const remainingTokens = Math.max(1, tokens.length - searchFrom);
    const expectedWindow = Math.max(
      lineWords.length * 2 + 4,
      Math.ceil((remainingTokens / remainingLines) * 2.4)
    );
    const searchLimit = Math.min(tokens.length, searchFrom + expectedWindow);

    let bestScore = 0;
    let bestStartIdx = -1;
    let bestEndIdx = -1;

    for (let startIdx = searchFrom; startIdx < searchLimit; startIdx++) {
      let score = 0;
      let cursor = startIdx;
      let firstMatchIdx = -1;
      let lastMatchIdx = -1;

      for (const word of lineWords) {
        let wordBest = 0;
        let wordBestPos = -1;
        const lookahead = Math.min(tokens.length, cursor + 4);
        for (let pos = cursor; pos < lookahead; pos++) {
          const sim = tokenSimilarity(word, tokens[pos].word);
          if (sim > wordBest) {
            wordBest = sim;
            wordBestPos = pos;
          }
          if (wordBest === 1) break;
        }
        if (wordBest > 0 && wordBestPos !== -1) {
          score += wordBest;
          if (firstMatchIdx === -1) firstMatchIdx = wordBestPos;
          lastMatchIdx = wordBestPos;
          cursor = wordBestPos + 1;
        }
      }

      const normalizedScore = score / lineWords.length;
      const distPenalty = ((startIdx - searchFrom) / Math.max(1, tokens.length)) * 0.25;
      const finalScore = normalizedScore - distPenalty;

      if (finalScore > bestScore && normalizedScore >= 0.42 && firstMatchIdx !== -1) {
        bestScore = finalScore;
        bestStartIdx = firstMatchIdx;
        bestEndIdx = lastMatchIdx;
      }
    }

    if (bestStartIdx !== -1) {
      matchedRanges[lineIdx] = {
        start: clamp(minTime + tokens[bestStartIdx].start, minTime, maxTime),
        end: clamp(minTime + tokens[bestEndIdx].end, minTime, maxTime),
      };
      searchFrom = Math.min(tokens.length - 1, Math.max(searchFrom + 1, bestEndIdx + 1));
    }
  }

  const resolved: AlignedLineResult[] = new Array(lines.length);
  for (let i = 0; i < lines.length; i++) {
    if (matchedRanges[i] !== null) {
      const range = matchedRanges[i]!;
      resolved[i] = {
        text: lines[i],
        time: range.start,
        confidence: "matched",
        words: distributeWords(lines[i], range.start, Math.max(range.start + 0.4, range.end)),
      };
      continue;
    }

    let prevIdx = i - 1;
    while (prevIdx >= 0 && matchedRanges[prevIdx] === null) prevIdx--;

    let nextIdx = i + 1;
    while (nextIdx < lines.length && matchedRanges[nextIdx] === null) nextIdx++;

    const prevTime = prevIdx >= 0 ? matchedRanges[prevIdx]!.start : minTime;
    const nextTime = nextIdx < lines.length ? matchedRanges[nextIdx]!.start : maxTime;
    const gapCount = nextIdx - prevIdx;
    const position = i - prevIdx;
    const interp = prevTime + ((nextTime - prevTime) * position) / Math.max(1, gapCount);

    resolved[i] = {
      text: lines[i],
      time: clamp(interp, minTime, maxTime),
      confidence: "interpolated",
      words: [],
    };
  }

  let floor = minTime;
  for (let i = 0; i < resolved.length; i++) {
    const next = clamp(Math.max(floor, resolved[i].time), minTime, maxTime);
    resolved[i] = {
      ...resolved[i],
      time: Number(next.toFixed(3)),
    };
    floor = next;
  }

  for (let i = 0; i < resolved.length; i++) {
    if (resolved[i].words.length === 0) {
      const nextTime =
        resolved[i + 1]?.time !== undefined && resolved[i + 1].time > resolved[i].time
          ? resolved[i + 1].time
          : Math.max(resolved[i].time + 1.5, maxTime);
      resolved[i] = {
        ...resolved[i],
        words: distributeWords(resolved[i].text, resolved[i].time, nextTime),
      };
    }
  }

  return resolved;
}
