import { create } from "zustand";
import {
  DEFAULT_AUDIO_EFFECTS,
  type AudioClip,
  type AudioEffects,
  type AudioSourceType,
  type LyricLine,
  type LyricWord,
  type SeekRequest,
} from "@/types/audio";
import { clampTime } from "@/lib/time";
import { hasLrcTimestamps, parseLrcToLines } from "@/lib/lrcParser";
import type { SavedProjectSnapshot } from "@/lib/projectStorage";

export interface YouTubeDownloadItem {
  id: string;
  videoId: string;
  url: string;
  title: string;
  author: string;
  format: "mp3" | "wav";
  bitrate: "192" | "320";
  duration: number;
  size: number;
  blob: Blob;
  objectUrl: string;
  createdAt: number;
}

interface SetAudioSourcePayload {
  sourceType: Exclude<AudioSourceType, null>;
  file: File | Blob;
  ext: string;
  title: string;
  duration?: number;
}

interface AudioState {
  sourceType: AudioSourceType;
  audioFile: File | Blob | null;
  audioUrl: string | null;
  audioExt: string;
  title: string;
  duration: number;
  isLoadingAudio: boolean;
  audioError: string | null;

  currentTime: number;
  isPlaying: boolean;
  isLoopingRegion: boolean;
  startTime: number;
  endTime: number;
  lockedDuration: number | null;
  seekRequest: SeekRequest | null;

  audioEffects: AudioEffects;
  clips: AudioClip[];

  includeLyrics: boolean;
  autoAdjustToTrim: boolean;
  excludeOutsideTrim: boolean;
  includeWordTimings: boolean;
  rawLyricsText: string;
  lyrics: LyricLine[];
  activeLyricIndex: number;

  isExporting: boolean;
  exportProgress: number;
  exportStage: string;
  exportError: string | null;

  youtubeHistory: YouTubeDownloadItem[];
  lastSavedAt: number | null;
  hasHydratedProject: boolean;

  setAudioSource: (payload: SetAudioSourcePayload) => void;
  clearAudio: () => void;
  setLoadingAudio: (loading: boolean) => void;
  setAudioError: (error: string | null) => void;
  setDuration: (duration: number) => void;
  setCurrentTime: (time: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setIsLoopingRegion: (looping: boolean) => void;
  setTrimRange: (startTime: number, endTime: number) => void;
  setLockedDuration: (seconds: number | null) => void;
  applyDurationPreset: (
    seconds: number,
    options?: { anchor?: "start" | "playhead"; lock?: boolean }
  ) => void;
  nudgeTrimRange: (deltaSeconds: number) => void;
  setStartFromPlayhead: () => void;
  setEndFromPlayhead: () => void;
  resetTrimRange: () => void;
  requestSeek: (time: number) => void;

  setAudioEffects: (partial: Partial<AudioEffects>) => void;
  resetAudioEffects: () => void;

  addClip: (name?: string) => void;
  renameClip: (id: string, name: string) => void;
  removeClip: (id: string) => void;
  selectClip: (id: string) => void;

  setIncludeLyrics: (include: boolean) => void;
  setAutoAdjustToTrim: (autoAdjust: boolean) => void;
  setExcludeOutsideTrim: (exclude: boolean) => void;
  setIncludeWordTimings: (include: boolean) => void;
  setRawLyricsText: (text: string) => void;
  parseRawLyricsToLines: () => number;
  setSyncedLyrics: (
    items: Array<{ text: string; time: number | null; words?: LyricWord[] }>,
    rawText?: string
  ) => void;
  setActiveLyricIndex: (index: number) => void;
  setLyricTime: (id: string, time: number | null) => void;
  stampActiveLyric: () => boolean;
  shiftAllTimestamps: (deltaSeconds: number) => void;
  clearLyricTime: (id: string) => void;
  resetAllTimestamps: () => void;

  setExportState: (
    state: Partial<Pick<AudioState, "isExporting" | "exportProgress" | "exportStage" | "exportError">>
  ) => void;
  addYoutubeDownload: (
    item: Omit<YouTubeDownloadItem, "id" | "objectUrl" | "createdAt">
  ) => YouTubeDownloadItem;
  removeYoutubeDownload: (id: string) => void;
  clearYoutubeHistory: () => void;

  hydrateFromProject: (snapshot: SavedProjectSnapshot) => void;
  setLastSavedAt: (ts: number | null) => void;
  setHasHydratedProject: (done: boolean) => void;
}

function makeId(prefix: string, index = 0): string {
  return `${prefix}-${index}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export const useAudioStore = create<AudioState>((set, get) => ({
  sourceType: null,
  audioFile: null,
  audioUrl: null,
  audioExt: "mp3",
  title: "",
  duration: 0,
  isLoadingAudio: false,
  audioError: null,

  currentTime: 0,
  isPlaying: false,
  isLoopingRegion: true,
  startTime: 0,
  endTime: 0,
  lockedDuration: null,
  seekRequest: null,

  audioEffects: { ...DEFAULT_AUDIO_EFFECTS },
  clips: [],

  includeLyrics: false,
  autoAdjustToTrim: true,
  excludeOutsideTrim: true,
  includeWordTimings: false,
  rawLyricsText: "",
  lyrics: [],
  activeLyricIndex: 0,

  isExporting: false,
  exportProgress: 0,
  exportStage: "",
  exportError: null,

  youtubeHistory: [],
  lastSavedAt: null,
  hasHydratedProject: false,

  setAudioSource: ({ sourceType, file, ext, title, duration = 0 }) => {
    const prevUrl = get().audioUrl;
    if (prevUrl && typeof window !== "undefined") {
      URL.revokeObjectURL(prevUrl);
    }
    const nextUrl = typeof window !== "undefined" ? URL.createObjectURL(file) : null;
    const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;

    set({
      sourceType,
      audioFile: file,
      audioUrl: nextUrl,
      audioExt: ext || "mp3",
      title,
      duration: safeDuration,
      isLoadingAudio: false,
      audioError: null,
      currentTime: 0,
      isPlaying: false,
      startTime: 0,
      endTime: safeDuration,
      lockedDuration: null,
      clips: [],
      seekRequest: null,
      exportError: null,
      exportProgress: 0,
      exportStage: "",
    });
  },

  clearAudio: () => {
    const prevUrl = get().audioUrl;
    if (prevUrl && typeof window !== "undefined") {
      URL.revokeObjectURL(prevUrl);
    }
    set({
      sourceType: null,
      audioFile: null,
      audioUrl: null,
      audioExt: "mp3",
      title: "",
      duration: 0,
      isLoadingAudio: false,
      audioError: null,
      currentTime: 0,
      isPlaying: false,
      startTime: 0,
      endTime: 0,
      lockedDuration: null,
      clips: [],
      audioEffects: { ...DEFAULT_AUDIO_EFFECTS },
      seekRequest: null,
      exportError: null,
      exportProgress: 0,
      exportStage: "",
      lastSavedAt: null,
    });
  },

  setLoadingAudio: (isLoadingAudio) => set({ isLoadingAudio }),
  setAudioError: (audioError) => set({ audioError }),

  setDuration: (duration) => {
    const safe = Number.isFinite(duration) && duration > 0 ? duration : 0;
    const currentStart = get().startTime;
    const currentEnd = get().endTime;
    const nextStart = clampTime(currentStart, 0, safe);
    const nextEnd =
      currentEnd > nextStart && currentEnd <= safe ? currentEnd : safe;

    set({
      duration: safe,
      startTime: nextStart,
      endTime: nextEnd,
    });
  },

  setCurrentTime: (currentTime) =>
    set({ currentTime: Number.isFinite(currentTime) && currentTime >= 0 ? currentTime : 0 }),

  setIsPlaying: (isPlaying) => set({ isPlaying }),
  setIsLoopingRegion: (isLoopingRegion) => set({ isLoopingRegion }),

  setTrimRange: (rawStart, rawEnd) => {
    const duration = get().duration;
    const maxBound = duration > 0 ? duration : Math.max(rawEnd, 0);
    const startTime = Number(clampTime(rawStart, 0, maxBound).toFixed(3));
    const endTime = Number(clampTime(rawEnd, startTime, maxBound).toFixed(3));
    set({ startTime, endTime });
  },

  setLockedDuration: (seconds) => {
    if (seconds === null) {
      set({ lockedDuration: null });
      return;
    }
    const duration = get().duration;
    const maxLen = duration > 0 ? duration : seconds;
    const safeLen = Number(clampTime(seconds, 0.2, maxLen).toFixed(3));
    set({ lockedDuration: safeLen });
  },

  applyDurationPreset: (seconds, options) => {
    const { duration, startTime, currentTime, lockedDuration } = get();
    if (!Number.isFinite(seconds) || seconds <= 0 || duration <= 0) return;

    const targetLen = Number(Math.min(seconds, duration).toFixed(3));
    const anchorTime = options?.anchor === "playhead" ? currentTime : startTime;

    let nextStart = anchorTime;
    let nextEnd = anchorTime + targetLen;

    if (nextEnd > duration) {
      nextEnd = duration;
      nextStart = Math.max(0, duration - targetLen);
    }

    set({
      startTime: Number(nextStart.toFixed(3)),
      endTime: Number(nextEnd.toFixed(3)),
      lockedDuration: options?.lock ? targetLen : lockedDuration,
    });
  },

  nudgeTrimRange: (deltaSeconds) => {
    const { duration, startTime, endTime, lockedDuration } = get();
    if (!Number.isFinite(deltaSeconds) || duration <= 0) return;

    const clipLen =
      lockedDuration !== null
        ? Math.min(lockedDuration, duration)
        : Math.max(0.2, endTime - startTime);

    const maxStart = Math.max(0, duration - clipLen);
    const nextStart = clampTime(startTime + deltaSeconds, 0, maxStart);
    const nextEnd = Math.min(duration, nextStart + clipLen);

    set({
      startTime: Number(nextStart.toFixed(3)),
      endTime: Number(nextEnd.toFixed(3)),
    });
  },

  setStartFromPlayhead: () => {
    const { duration, currentTime, endTime, lockedDuration } = get();
    if (duration <= 0) return;

    if (lockedDuration !== null) {
      const targetLen = Math.min(lockedDuration, duration);
      let nextStart = clampTime(currentTime, 0, duration);
      let nextEnd = nextStart + targetLen;
      if (nextEnd > duration) {
        nextEnd = duration;
        nextStart = Math.max(0, duration - targetLen);
      }
      set({
        startTime: Number(nextStart.toFixed(3)),
        endTime: Number(nextEnd.toFixed(3)),
      });
      return;
    }

    const nextStart = clampTime(currentTime, 0, Math.max(0, duration - 0.2));
    const nextEnd = nextStart >= endTime - 0.2 ? duration : endTime;
    set({
      startTime: Number(nextStart.toFixed(3)),
      endTime: Number(nextEnd.toFixed(3)),
    });
  },

  setEndFromPlayhead: () => {
    const { duration, currentTime, startTime, lockedDuration } = get();
    if (duration <= 0) return;

    if (lockedDuration !== null) {
      const targetLen = Math.min(lockedDuration, duration);
      const nextEnd = clampTime(currentTime, targetLen, duration);
      const nextStart = Math.max(0, nextEnd - targetLen);
      set({
        startTime: Number(nextStart.toFixed(3)),
        endTime: Number(nextEnd.toFixed(3)),
      });
      return;
    }

    const nextEnd = clampTime(currentTime, Math.min(duration, 0.2), duration);
    const nextStart = nextEnd <= startTime + 0.2 ? 0 : startTime;
    set({
      startTime: Number(nextStart.toFixed(3)),
      endTime: Number(nextEnd.toFixed(3)),
    });
  },

  resetTrimRange: () => {
    const duration = get().duration;
    set({ startTime: 0, endTime: duration, lockedDuration: null });
  },

  requestSeek: (time) => {
    const duration = get().duration;
    const safe = duration > 0 ? clampTime(time, 0, duration) : Math.max(0, time);
    set({
      currentTime: safe,
      seekRequest: { time: safe, nonce: Date.now() + Math.random() },
    });
  },

  setAudioEffects: (partial) =>
    set((state) => ({
      audioEffects: {
        ...state.audioEffects,
        ...partial,
      },
    })),

  resetAudioEffects: () => set({ audioEffects: { ...DEFAULT_AUDIO_EFFECTS } }),

  addClip: (name) => {
    const { startTime, endTime, clips } = get();
    if (endTime - startTime < 0.2) return;
    const clipName = name?.trim() || `Klip ${clips.length + 1}`;
    const newClip: AudioClip = {
      id: makeId("clip", clips.length),
      name: clipName,
      startTime: Number(startTime.toFixed(3)),
      endTime: Number(endTime.toFixed(3)),
    };
    set({ clips: [...clips, newClip] });
  },

  renameClip: (id, name) =>
    set((state) => ({
      clips: state.clips.map((clip) => (clip.id === id ? { ...clip, name } : clip)),
    })),

  removeClip: (id) =>
    set((state) => ({
      clips: state.clips.filter((clip) => clip.id !== id),
    })),

  selectClip: (id) => {
    const target = get().clips.find((clip) => clip.id === id);
    if (!target) return;
    set({
      startTime: target.startTime,
      endTime: target.endTime,
      lockedDuration: null,
      currentTime: target.startTime,
      seekRequest: { time: target.startTime, nonce: Date.now() + Math.random() },
    });
  },

  setIncludeLyrics: (includeLyrics) => set({ includeLyrics }),
  setAutoAdjustToTrim: (autoAdjustToTrim) => set({ autoAdjustToTrim }),
  setExcludeOutsideTrim: (excludeOutsideTrim) => set({ excludeOutsideTrim }),
  setIncludeWordTimings: (includeWordTimings) => set({ includeWordTimings }),
  setRawLyricsText: (rawLyricsText) => set({ rawLyricsText }),

  parseRawLyricsToLines: () => {
    const { rawLyricsText, lyrics: existing } = get();

    if (hasLrcTimestamps(rawLyricsText)) {
      const parsedLrc = parseLrcToLines(rawLyricsText);
      if (parsedLrc.length > 0) {
        const nextLyrics: LyricLine[] = parsedLrc.map((item, index) => ({
          id: makeId("line", index),
          text: item.text,
          time: item.time,
        }));
        set({
          lyrics: nextLyrics,
          activeLyricIndex: 0,
        });
        return nextLyrics.length;
      }
    }

    const lines = rawLyricsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    const remainingByText = new Map<string, LyricLine[]>();
    for (const item of existing) {
      const key = item.text.trim();
      const bucket = remainingByText.get(key) ?? [];
      bucket.push(item);
      remainingByText.set(key, bucket);
    }

    const nextLyrics: LyricLine[] = lines.map((text, index) => {
      const bucket = remainingByText.get(text);
      const reused = bucket?.shift();
      return {
        id: reused?.id ?? makeId("line", index),
        text,
        time: reused?.time ?? null,
        words: reused?.words,
      };
    });

    set({
      lyrics: nextLyrics,
      activeLyricIndex: 0,
    });
    return nextLyrics.length;
  },

  setSyncedLyrics: (items, rawText) => {
    const nextLyrics: LyricLine[] = items
      .filter((item) => item.text.trim().length > 0)
      .map((item, index) => ({
        id: makeId("line", index),
        text: item.text.trim(),
        time:
          item.time !== null && Number.isFinite(item.time) && item.time >= 0
            ? Number(item.time.toFixed(3))
            : null,
        words: item.words,
      }));

    set({
      includeLyrics: true,
      lyrics: nextLyrics,
      rawLyricsText: rawText ?? nextLyrics.map((line) => line.text).join("\n"),
      activeLyricIndex: 0,
    });
  },

  setActiveLyricIndex: (index) => {
    const maxIdx = Math.max(0, get().lyrics.length - 1);
    set({ activeLyricIndex: Math.min(Math.max(0, index), maxIdx) });
  },

  setLyricTime: (id, time) => {
    const duration = get().duration;
    const nextTime =
      time === null
        ? null
        : Number(
            (duration > 0 ? clampTime(time, 0, duration) : Math.max(0, time)).toFixed(3)
          );
    set((state) => ({
      lyrics: state.lyrics.map((line) =>
        line.id === id ? { ...line, time: nextTime, words: undefined } : line
      ),
    }));
  },

  stampActiveLyric: () => {
    const { lyrics, activeLyricIndex, currentTime, duration } = get();
    if (lyrics.length === 0) return false;
    const target = lyrics[activeLyricIndex];
    if (!target) return false;

    const clamped = duration > 0 ? clampTime(currentTime, 0, duration) : Math.max(0, currentTime);
    const stamped = Number(clamped.toFixed(3));
    const nextIndex = Math.min(activeLyricIndex + 1, lyrics.length - 1);

    set((state) => ({
      lyrics: state.lyrics.map((line) =>
        line.id === target.id ? { ...line, time: stamped, words: undefined } : line
      ),
      activeLyricIndex: nextIndex,
    }));
    return true;
  },

  shiftAllTimestamps: (deltaSeconds) => {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds === 0) return;
    const duration = get().duration;
    const maxBound = duration > 0 ? duration : Number.POSITIVE_INFINITY;

    set((state) => ({
      lyrics: state.lyrics.map((line) => {
        if (line.time === null) return line;
        const shiftedTime = Number(clampTime(line.time + deltaSeconds, 0, maxBound).toFixed(3));
        const shiftedWords = line.words?.map((w) => ({
          word: w.word,
          start: Number(clampTime(w.start + deltaSeconds, 0, maxBound).toFixed(3)),
          end: Number(clampTime(w.end + deltaSeconds, 0, maxBound).toFixed(3)),
        }));
        return {
          ...line,
          time: shiftedTime,
          words: shiftedWords,
        };
      }),
    }));
  },

  clearLyricTime: (id) => {
    set((state) => ({
      lyrics: state.lyrics.map((line) =>
        line.id === id ? { ...line, time: null, words: undefined } : line
      ),
    }));
  },

  resetAllTimestamps: () => {
    set((state) => ({
      lyrics: state.lyrics.map((line) => ({ ...line, time: null, words: undefined })),
      activeLyricIndex: 0,
    }));
  },

  setExportState: (partial) => set(partial),

  addYoutubeDownload: (item) => {
    const objectUrl =
      typeof window !== "undefined" ? URL.createObjectURL(item.blob) : "";
    const entry: YouTubeDownloadItem = {
      ...item,
      id: makeId("yt"),
      objectUrl,
      createdAt: Date.now(),
    };

    const current = get().youtubeHistory;
    const next = [entry, ...current];
    if (next.length > 10) {
      const evicted = next.splice(10);
      if (typeof window !== "undefined") {
        for (const old of evicted) {
          if (old.objectUrl) URL.revokeObjectURL(old.objectUrl);
        }
      }
    }
    set({ youtubeHistory: next });
    return entry;
  },

  removeYoutubeDownload: (id) => {
    const target = get().youtubeHistory.find((item) => item.id === id);
    if (target?.objectUrl && typeof window !== "undefined") {
      URL.revokeObjectURL(target.objectUrl);
    }
    set((state) => ({
      youtubeHistory: state.youtubeHistory.filter((item) => item.id !== id),
    }));
  },

  clearYoutubeHistory: () => {
    const existing = get().youtubeHistory;
    if (typeof window !== "undefined") {
      for (const item of existing) {
        if (item.objectUrl) URL.revokeObjectURL(item.objectUrl);
      }
    }
    set({ youtubeHistory: [] });
  },

  hydrateFromProject: (snapshot) => {
    const prevUrl = get().audioUrl;
    if (prevUrl && typeof window !== "undefined") {
      URL.revokeObjectURL(prevUrl);
    }
    const nextUrl =
      typeof window !== "undefined" ? URL.createObjectURL(snapshot.audioBlob) : null;

    set({
      sourceType: snapshot.sourceType,
      audioFile: snapshot.audioBlob,
      audioUrl: nextUrl,
      audioExt: snapshot.audioExt || "mp3",
      title: snapshot.title,
      duration: snapshot.duration,
      startTime: snapshot.startTime,
      endTime: snapshot.endTime,
      lockedDuration: snapshot.lockedDuration,
      clips: snapshot.clips ?? [],
      audioEffects: { ...DEFAULT_AUDIO_EFFECTS, ...(snapshot.audioEffects ?? {}) },
      includeLyrics: snapshot.includeLyrics,
      autoAdjustToTrim: snapshot.autoAdjustToTrim,
      excludeOutsideTrim: snapshot.excludeOutsideTrim,
      includeWordTimings: snapshot.includeWordTimings ?? false,
      rawLyricsText: snapshot.rawLyricsText,
      lyrics: snapshot.lyrics ?? [],
      activeLyricIndex: 0,
      lastSavedAt: snapshot.savedAt,
      hasHydratedProject: true,
    });
  },

  setLastSavedAt: (lastSavedAt) => set({ lastSavedAt }),
  setHasHydratedProject: (hasHydratedProject) => set({ hasHydratedProject }),
}));
