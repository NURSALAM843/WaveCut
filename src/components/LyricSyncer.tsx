"use client";

import * as React from "react";
import {
  AlertCircle,
  AlertTriangle,
  AudioLines,
  CheckCircle2,
  Clock,
  Keyboard,
  ListMusic,
  Loader2,
  Play,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { useAudioStore } from "@/store/useAudioStore";
import { cleanTrackQuery, hasLrcTimestamps, parseLrcToLines } from "@/lib/lrcParser";
import { findActiveLyricIndex } from "@/lib/lyricExporter";
import { formatTimeDisplay, parseTimeInput } from "@/lib/time";
import type { LyricLine, LyricWord } from "@/types/audio";
import { LyricCanvasPreview } from "@/components/LyricCanvasPreview";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type LyricTab = "auto" | "input" | "sync" | "canvas";
type SyncScope = "trim" | "full";
type SyncLanguage = "auto" | "indonesian" | "english";

interface LrclibSearchItem {
  id: number;
  trackName: string;
  artistName: string;
  albumName: string;
  duration: number;
  syncedLyrics: string | null;
  plainLyrics: string | null;
  hasSynced: boolean;
}

interface LyricTimeFieldProps {
  line: LyricLine;
  index: number;
  disabled: boolean;
  onCommit: (id: string, value: number | null) => void;
}

function LyricTimeField({ line, index, disabled, onCommit }: LyricTimeFieldProps) {
  const formatted = line.time !== null ? formatTimeDisplay(line.time) : "";
  const [draft, setDraft] = React.useState(formatted);
  const [isEditing, setIsEditing] = React.useState(false);
  const [invalid, setInvalid] = React.useState(false);

  const displayValue = isEditing ? draft : formatted;

  const handleCommit = () => {
    setIsEditing(false);
    const trimmed = draft.trim();
    if (!trimmed) {
      setInvalid(false);
      onCommit(line.id, null);
      return;
    }
    const parsed = parseTimeInput(trimmed);
    if (parsed === null) {
      setInvalid(true);
      setDraft(formatted);
      return;
    }
    setInvalid(false);
    onCommit(line.id, parsed);
  };

  return (
    <Input
      id={`lyric-time-${line.id}`}
      aria-label={`Timestamp baris ${index + 1}`}
      placeholder="mm:ss.ms"
      value={displayValue}
      disabled={disabled}
      onFocus={() => {
        setDraft(formatted);
        setIsEditing(true);
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        if (invalid) setInvalid(false);
      }}
      onBlur={handleCommit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          handleCommit();
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      className={cn(
        "min-h-10 w-28 font-mono tabular-nums text-xs sm:text-sm px-2.5",
        invalid && "border-error-border"
      )}
    />
  );
}

export function LyricSyncer() {
  const audioFile = useAudioStore((s) => s.audioFile);
  const audioUrl = useAudioStore((s) => s.audioUrl);
  const title = useAudioStore((s) => s.title);
  const duration = useAudioStore((s) => s.duration);
  const currentTime = useAudioStore((s) => s.currentTime);
  const isPlaying = useAudioStore((s) => s.isPlaying);
  const startTime = useAudioStore((s) => s.startTime);
  const endTime = useAudioStore((s) => s.endTime);

  const includeLyrics = useAudioStore((s) => s.includeLyrics);
  const autoAdjustToTrim = useAudioStore((s) => s.autoAdjustToTrim);
  const excludeOutsideTrim = useAudioStore((s) => s.excludeOutsideTrim);
  const rawLyricsText = useAudioStore((s) => s.rawLyricsText);
  const lyrics = useAudioStore((s) => s.lyrics);
  const activeLyricIndex = useAudioStore((s) => s.activeLyricIndex);

  const setIncludeLyrics = useAudioStore((s) => s.setIncludeLyrics);
  const setAutoAdjustToTrim = useAudioStore((s) => s.setAutoAdjustToTrim);
  const setExcludeOutsideTrim = useAudioStore((s) => s.setExcludeOutsideTrim);
  const setRawLyricsText = useAudioStore((s) => s.setRawLyricsText);
  const parseRawLyricsToLines = useAudioStore((s) => s.parseRawLyricsToLines);
  const setSyncedLyrics = useAudioStore((s) => s.setSyncedLyrics);
  const setActiveLyricIndex = useAudioStore((s) => s.setActiveLyricIndex);
  const setLyricTime = useAudioStore((s) => s.setLyricTime);
  const stampActiveLyric = useAudioStore((s) => s.stampActiveLyric);
  const shiftAllTimestamps = useAudioStore((s) => s.shiftAllTimestamps);
  const clearLyricTime = useAudioStore((s) => s.clearLyricTime);
  const resetAllTimestamps = useAudioStore((s) => s.resetAllTimestamps);
  const requestSeek = useAudioStore((s) => s.requestSeek);

  const [activeTab, setActiveTab] = React.useState<LyricTab>("auto");
  const [tapShortcutsEnabled, setTapShortcutsEnabled] = React.useState(true);
  const [autoFollowPlayback, setAutoFollowPlayback] = React.useState(true);
  const [statusNote, setStatusNote] = React.useState<string | null>(null);

  const listRef = React.useRef<HTMLUListElement | null>(null);
  const rowRefs = React.useRef<Map<number, HTMLLIElement>>(new Map());

  // LRCLIB search state
  const suggestedQuery = React.useMemo(() => cleanTrackQuery(title), [title]);
  const [searchDraft, setSearchDraft] = React.useState("");
  const [hasEditedQuery, setHasEditedQuery] = React.useState(false);
  const [isSearchingLrc, setIsSearchingLrc] = React.useState(false);
  const [lrcSearchError, setLrcSearchError] = React.useState<string | null>(null);
  const [lrcResults, setLrcResults] = React.useState<LrclibSearchItem[] | null>(null);

  // AI Whisper Auto-Sync state
  const [syncScope, setSyncScope] = React.useState<SyncScope>("trim");
  const [syncLanguage, setSyncLanguage] = React.useState<SyncLanguage>("auto");
  const [isAutoSyncing, setIsAutoSyncing] = React.useState(false);
  const [autoSyncError, setAutoSyncError] = React.useState<string | null>(null);
  const [autoSyncSuccess, setAutoSyncSuccess] = React.useState<string | null>(null);

  const searchQuery = hasEditedQuery ? searchDraft : suggestedQuery;
  const hasAudio = Boolean(audioUrl && audioFile);
  const rawLineCount = rawLyricsText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0).length;

  const handleLoadLyrics = () => {
    const isLrc = hasLrcTimestamps(rawLyricsText);
    const count = parseRawLyricsToLines();
    if (count === 0) {
      setStatusNote("Tempel minimal satu baris lirik sebelum memuat ke editor.");
      return;
    }
    setStatusNote(
      isLrc
        ? `${count} baris lirik beserta timestamp .LRC berhasil diimpor.`
        : `${count} baris lirik dimuat ke editor.`
    );
    setActiveTab("sync");
  };

  const handleSearchLrclib = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setLrcSearchError("Masukkan judul lagu atau nama artis untuk dicari.");
      return;
    }

    setLrcSearchError(null);
    setAutoSyncSuccess(null);
    setIsSearchingLrc(true);
    try {
      const params = new URLSearchParams({ q });
      if (duration > 0) params.set("duration", String(Math.round(duration)));
      const response = await fetch(`/api/lyrics-search?${params.toString()}`);
      const data = (await response.json()) as {
        results?: LrclibSearchItem[];
        error?: string;
      };
      if (!response.ok) {
        setLrcSearchError(data.error || `Gagal mencari lirik (status ${response.status}).`);
        setLrcResults(null);
        return;
      }
      setLrcResults(data.results ?? []);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Koneksi terputus.";
      setLrcSearchError(`Tidak dapat mencari lirik: ${reason}`);
      setLrcResults(null);
    } finally {
      setIsSearchingLrc(false);
    }
  };

  const handleApplyLrclib = (item: LrclibSearchItem) => {
    if (item.syncedLyrics) {
      const parsed = parseLrcToLines(item.syncedLyrics);
      if (parsed.length > 0) {
        setSyncedLyrics(parsed, item.syncedLyrics);
        setAutoSyncSuccess(
          `Lirik bertimestamp "${item.trackName}" oleh ${item.artistName} (${parsed.length} baris) berhasil diterapkan.`
        );
        setAutoSyncError(null);
        setActiveTab("sync");
        return;
      }
    }

    if (item.plainLyrics) {
      setRawLyricsText(item.plainLyrics);
      setStatusNote(
        `Teks lirik "${item.trackName}" dimuat (tanpa timestamp). Jalankan Auto-Sync AI atau Tap-to-Sync.`
      );
      setActiveTab("input");
    }
  };

  const handleRunAiAutoSync = async () => {
    if (!audioFile) {
      setAutoSyncError("Muat berkas audio terlebih dahulu sebelum menjalankan Auto-Sync AI.");
      return;
    }

    setAutoSyncError(null);
    setAutoSyncSuccess(null);
    setIsAutoSyncing(true);

    try {
      const form = new FormData();
      const fileName = audioFile instanceof File ? audioFile.name : `audio.${useAudioStore.getState().audioExt}`;
      form.append("audio", audioFile, fileName);
      form.append("startTime", syncScope === "trim" ? String(startTime) : "0");
      form.append("endTime", syncScope === "trim" ? String(endTime) : String(duration || 0));
      form.append("language", syncLanguage);

      // Only send plain lyrics text if user pasted non-LRC text (avoid passing [mm:ss] tags to aligner)
      if (rawLineCount > 0 && !hasLrcTimestamps(rawLyricsText)) {
        form.append("lyricsText", rawLyricsText);
      }

      const response = await fetch("/api/auto-sync", {
        method: "POST",
        body: form,
      });

      const data = (await response.json()) as {
        mode?: "aligned" | "transcribed";
        engine?: string;
        matchedCount?: number;
        totalCount?: number;
        lines?: Array<{ text: string; time: number; confidence: string; words?: LyricWord[] }>;
        error?: string;
      };

      if (!response.ok || !data.lines || data.lines.length === 0) {
        setAutoSyncError(data.error || "Auto-Sync AI tidak berhasil menghasilkan timestamp.");
        return;
      }

      setSyncedLyrics(
        data.lines.map((l) => ({ text: l.text, time: l.time, words: l.words })),
        data.lines.map((l) => l.text).join("\n")
      );

      if (data.mode === "aligned") {
        const interpolated = (data.totalCount ?? 0) - (data.matchedCount ?? 0);
        setAutoSyncSuccess(
          `${data.totalCount} baris dicocokkan oleh ${data.engine} (${data.matchedCount} cocok langsung${interpolated > 0 ? `, ${interpolated} diinterpolasi` : ""}).`
        );
      } else {
        setAutoSyncSuccess(
          `${data.lines.length} baris ditranskripsi dan diberi timestamp oleh ${data.engine}.`
        );
      }

      setActiveTab("sync");
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Koneksi terputus.";
      setAutoSyncError(`Gagal menjalankan Auto-Sync AI: ${reason}`);
    } finally {
      setIsAutoSyncing(false);
    }
  };

  React.useEffect(() => {
    if (
      !includeLyrics ||
      activeTab !== "sync" ||
      !tapShortcutsEnabled ||
      !hasAudio ||
      lyrics.length === 0
    ) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" && event.key !== "Enter") return;

      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          tag === "BUTTON" ||
          tag === "A" ||
          target.isContentEditable ||
          target.getAttribute("role") === "switch" ||
          target.getAttribute("role") === "tab"
        ) {
          return;
        }
      }

      event.preventDefault();
      stampActiveLyric();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [includeLyrics, activeTab, tapShortcutsEnabled, hasAudio, lyrics.length, stampActiveLyric]);

  const syncedCount = lyrics.filter((line) => line.time !== null).length;

  const playingLyricIndex = React.useMemo(
    () => findActiveLyricIndex(lyrics, currentTime),
    [lyrics, currentTime]
  );

  const waitingToStampUnsynced =
    lyrics[activeLyricIndex]?.time === null && syncedCount < lyrics.length;
  const isLiveFollowing =
    autoFollowPlayback && syncedCount > 0 && playingLyricIndex >= 0 && !waitingToStampUnsynced;

  const displayedIndex = isLiveFollowing ? playingLyricIndex : activeLyricIndex;
  const displayedLine = lyrics[displayedIndex];
  const nextLine = lyrics[displayedIndex + 1];

  // Auto-scroll ONLY the inner lyric list when the active line changes during playback/scrubbing
  React.useEffect(() => {
    if (!includeLyrics || activeTab !== "sync" || !isLiveFollowing || playingLyricIndex < 0) {
      return;
    }
    const activeEl = document.activeElement;
    if (activeEl && activeEl.tagName === "INPUT") {
      return;
    }

    const listEl = listRef.current;
    const rowEl = rowRefs.current.get(playingLyricIndex);
    if (!listEl || !rowEl) return;

    const targetTop = rowEl.offsetTop - listEl.clientHeight / 2 + rowEl.offsetHeight / 2;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    listEl.scrollTo({
      top: Math.max(0, targetTop),
      behavior: prefersReduced ? "auto" : "smooth",
    });
  }, [playingLyricIndex, isLiveFollowing, activeTab, includeLyrics]);

  return (
    <Card className="h-full flex flex-col border-border">
      <CardHeader className="pb-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2">
              <ListMusic className="h-5 w-5 shrink-0 text-accent-text" aria-hidden="true" />
              <span>Sinkronisasi Lirik (Auto &amp; Manual)</span>
            </CardTitle>
            <CardDescription>
              Ambil lirik bertimestamp dari LRCLIB, sinkronkan otomatis dengan AI Whisper, atau sempurnakan manual.
            </CardDescription>
          </div>
          <div className="flex min-h-11 items-center gap-2.5 shrink-0">
            <Switch
              id="include-lyrics-switch"
              checked={includeLyrics}
              onCheckedChange={setIncludeLyrics}
            />
            <Label htmlFor="include-lyrics-switch" className="text-sm font-medium whitespace-nowrap">
              Sertakan Lirik
            </Label>
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex-1 flex flex-col gap-4">
        {!includeLyrics ? (
          <div className="rounded-md border border-border bg-muted/50 px-4 py-6 text-sm text-muted-foreground leading-relaxed">
            Fitur lirik sedang dinonaktifkan. Anda tetap bisa memotong dan mengunduh audio tanpa berkas lirik, atau aktifkan sakelar Sertakan Lirik di atas untuk memakai Auto-Sync (LRCLIB / AI Whisper) dan ekspor .LRC, .SRT, atau .JSON.
          </div>
        ) : (
          <>
            <div
              role="tablist"
              aria-label="Tahapan penyuntingan lirik"
              className="grid grid-cols-2 gap-1 rounded-md border border-border bg-muted p-1 sm:grid-cols-4"
            >
              <button
                id="lyric-tab-auto"
                type="button"
                role="tab"
                aria-selected={activeTab === "auto"}
                aria-controls="lyric-panel-auto"
                onClick={() => setActiveTab("auto")}
                className={cn(
                  "flex min-h-10 items-center justify-center rounded-sm px-2 sm:px-3 text-xs sm:text-sm font-medium transition-colors",
                  activeTab === "auto"
                    ? "bg-card text-foreground border border-border"
                    : "text-muted-foreground hover:text-foreground border border-transparent"
                )}
              >
                Auto-Sync
              </button>
              <button
                id="lyric-tab-input"
                type="button"
                role="tab"
                aria-selected={activeTab === "input"}
                aria-controls="lyric-panel-input"
                onClick={() => setActiveTab("input")}
                className={cn(
                  "flex min-h-10 items-center justify-center rounded-sm px-2 sm:px-3 text-xs sm:text-sm font-medium transition-colors",
                  activeTab === "input"
                    ? "bg-card text-foreground border border-border"
                    : "text-muted-foreground hover:text-foreground border border-transparent"
                )}
              >
                Teks / .LRC
              </button>
              <button
                id="lyric-tab-sync"
                type="button"
                role="tab"
                aria-selected={activeTab === "sync"}
                aria-controls="lyric-panel-sync"
                onClick={() => setActiveTab("sync")}
                className={cn(
                  "flex min-h-10 items-center justify-center rounded-sm px-2 sm:px-3 text-xs sm:text-sm font-medium transition-colors",
                  activeTab === "sync"
                    ? "bg-card text-foreground border border-border"
                    : "text-muted-foreground hover:text-foreground border border-transparent"
                )}
              >
                Editor ({syncedCount}/{lyrics.length})
              </button>
              <button
                id="lyric-tab-canvas"
                type="button"
                role="tab"
                aria-selected={activeTab === "canvas"}
                aria-controls="lyric-panel-canvas"
                onClick={() => setActiveTab("canvas")}
                className={cn(
                  "flex min-h-10 items-center justify-center rounded-sm px-2 sm:px-3 text-xs sm:text-sm font-medium transition-colors",
                  activeTab === "canvas"
                    ? "bg-card text-foreground border border-border"
                    : "text-muted-foreground hover:text-foreground border border-transparent"
                )}
              >
                Kanvas Video
              </button>
            </div>

            {autoSyncSuccess && (
              <Alert variant="success">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{autoSyncSuccess}</span>
              </Alert>
            )}

            {/* TAB 1: AUTO-SYNC (LRCLIB + AI WHISPER) */}
            {activeTab === "auto" && (
              <div
                id="lyric-panel-auto"
                role="tabpanel"
                aria-labelledby="lyric-tab-auto"
                className="space-y-5"
              >
                {/* Option 1: LRCLIB Instant Synced Lyrics */}
                <section
                  aria-labelledby="lrclib-heading"
                  className="space-y-3 rounded-md border border-border bg-muted/35 p-4"
                >
                  <div className="space-y-1">
                    <h3 id="lrclib-heading" className="text-sm font-semibold text-foreground">
                      1. Cari Lirik Bertimestamp Otomatis (LRCLIB)
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Gratis dan instan untuk lagu rilis resmi. Timestamps langsung masuk dan ikut menyesuaikan awal potongan.
                    </p>
                  </div>

                  <form onSubmit={handleSearchLrclib} className="flex flex-col gap-2 sm:flex-row">
                    <Label htmlFor="lrclib-query-input" className="sr-only">
                      Cari judul lagu atau artis di LRCLIB
                    </Label>
                    <Input
                      id="lrclib-query-input"
                      placeholder="Judul lagu dan nama artis..."
                      value={searchQuery}
                      onChange={(e) => {
                        setHasEditedQuery(true);
                        setSearchDraft(e.target.value);
                        if (lrcSearchError) setLrcSearchError(null);
                      }}
                      disabled={isSearchingLrc}
                      className="flex-1"
                    />
                    <Button
                      type="submit"
                      variant="secondary"
                      disabled={isSearchingLrc || searchQuery.trim().length === 0}
                      className="sm:shrink-0"
                    >
                      {isSearchingLrc ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          <span>Mencari...</span>
                        </>
                      ) : (
                        <>
                          <Search className="h-4 w-4" aria-hidden="true" />
                          <span>Cari Lirik</span>
                        </>
                      )}
                    </Button>
                  </form>

                  {lrcSearchError && (
                    <Alert variant="error">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{lrcSearchError}</span>
                    </Alert>
                  )}

                  {lrcResults !== null && lrcResults.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                      Tidak ditemukan lirik untuk kata kunci tersebut. Coba perpendek judul atau gunakan Auto-Sync AI di bawah.
                    </p>
                  )}

                  {lrcResults && lrcResults.length > 0 && (
                    <ul className="space-y-2 max-h-64 overflow-y-auto pr-1" aria-label="Hasil pencarian lirik LRCLIB">
                      {lrcResults.map((item) => (
                        <li
                          key={item.id}
                          className="flex flex-col gap-2 rounded-md border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="truncate text-sm font-semibold text-foreground">
                              {item.trackName}
                            </p>
                            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                              <span className="truncate">{item.artistName}</span>
                              {item.duration > 0 && (
                                <span className="font-mono tabular-nums">
                                  {formatTimeDisplay(item.duration)}
                                </span>
                              )}
                              <span
                                className={cn(
                                  "rounded-sm border px-1.5 py-0.5 text-[11px] font-medium",
                                  item.hasSynced
                                    ? "border-success-border bg-success-bg text-success-text"
                                    : "border-border bg-muted text-muted-foreground"
                                )}
                              >
                                {item.hasSynced ? "Bertimestamp" : "Teks saja"}
                              </span>
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant={item.hasSynced ? "default" : "outline"}
                            onClick={() => handleApplyLrclib(item)}
                            className="sm:shrink-0"
                          >
                            {item.hasSynced ? "Terapkan" : "Muat Teks"}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* Option 2: Local/Cloud AI Whisper Auto-Sync */}
                <section
                  aria-labelledby="ai-sync-heading"
                  className="space-y-3.5 rounded-md border border-border bg-deck studio-deck p-4"
                >
                  <div className="space-y-1">
                    <h3
                      id="ai-sync-heading"
                      className="flex items-center gap-2 text-sm font-semibold text-foreground"
                    >
                      <AudioLines className="h-4 w-4 text-accent-text" aria-hidden="true" />
                      <span>2. Auto-Sync AI dari Audio (Whisper)</span>
                    </h3>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Menganalisis vokal langsung dari audio (cocok untuk cover, rekaman sendiri, atau lagu yang tidak ada di LRCLIB). Tanpa perlu API key.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="sync-scope-select" className="text-xs">
                        Cakupan audio
                      </Label>
                      <select
                        id="sync-scope-select"
                        value={syncScope}
                        onChange={(e) => setSyncScope(e.target.value as SyncScope)}
                        disabled={isAutoSyncing}
                        className="flex min-h-11 w-full rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground"
                      >
                        <option value="trim">
                          Area Potong ({formatTimeDisplay(Math.max(0, endTime - startTime))})
                        </option>
                        <option value="full">
                          Seluruh Audio ({formatTimeDisplay(duration)})
                        </option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="sync-language-select" className="text-xs">
                        Bahasa vokal
                      </Label>
                      <select
                        id="sync-language-select"
                        value={syncLanguage}
                        onChange={(e) => setSyncLanguage(e.target.value as SyncLanguage)}
                        disabled={isAutoSyncing}
                        className="flex min-h-11 w-full rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground"
                      >
                        <option value="auto">Otomatis</option>
                        <option value="indonesian">Indonesia</option>
                        <option value="english">Inggris</option>
                      </select>
                    </div>
                  </div>

                  <p className="text-xs text-muted-foreground">
                    {rawLineCount > 0 && !hasLrcTimestamps(rawLyricsText)
                      ? `Mode pencocokan: AI akan mencocokkan timestamp ke ${rawLineCount} baris lirik di tab Teks / .LRC.`
                      : "Mode transkripsi: Karena tab Teks / .LRC masih kosong, AI akan membuat teks lirik beserta timestamp sekaligus."}
                  </p>

                  <Button
                    onClick={() => void handleRunAiAutoSync()}
                    disabled={!hasAudio || isAutoSyncing}
                    size="lg"
                    className="w-full"
                  >
                    {isAutoSyncing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>Menyinkronkan dengan AI Whisper...</span>
                      </>
                    ) : (
                      <>
                        <AudioLines className="h-4 w-4" aria-hidden="true" />
                        <span>Jalankan Auto-Sync AI</span>
                      </>
                    )}
                  </Button>

                  {isAutoSyncing && (
                    <Alert variant="info">
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin mt-0.5" aria-hidden="true" />
                      <span>
                        Menganalisis vokal dengan model Whisper. Pemakaian pertama kali mengunduh bobot model sekitar 40 MB sekali saja dan disimpan di cache server.
                      </span>
                    </Alert>
                  )}

                  {!hasAudio && (
                    <p className="text-xs text-warning-text">
                      Muat berkas audio atau tautan YouTube terlebih dahulu untuk mengaktifkan Auto-Sync AI.
                    </p>
                  )}

                  {autoSyncError && (
                    <Alert variant="error">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{autoSyncError}</span>
                    </Alert>
                  )}
                </section>
              </div>
            )}

            {/* TAB 2: PASTE PLAIN OR LRC */}
            {activeTab === "input" && (
              <div
                id="lyric-panel-input"
                role="tabpanel"
                aria-labelledby="lyric-tab-input"
                className="space-y-3"
              >
                <div className="space-y-1.5">
                  <Label htmlFor="raw-lyrics-textarea">
                    Teks Lirik (teks biasa atau format .LRC dengan [mm:ss.xx])
                  </Label>
                  <Textarea
                    id="raw-lyrics-textarea"
                    value={rawLyricsText}
                    onChange={(e) => {
                      setRawLyricsText(e.target.value);
                      if (statusNote) setStatusNote(null);
                    }}
                    placeholder={"Baris pertama lirik di sini\nBaris kedua lirik di sini\n\nAtau tempel format .LRC:\n[00:10.50]Baris pertama lirik"}
                    className="min-h-48"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Button onClick={handleLoadLyrics}>Muat ke Editor</Button>
                  <Button variant="outline" onClick={() => setActiveTab("auto")}>
                    Buka Auto-Sync
                  </Button>
                  {statusNote && (
                    <span className="text-xs text-muted-foreground">{statusNote}</span>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: EDITOR / TAP-TO-SYNC / FINE-TUNE */}
            {activeTab === "sync" && (
              <div
                id="lyric-panel-sync"
                role="tabpanel"
                aria-labelledby="lyric-tab-sync"
                className="flex flex-col gap-4"
              >
                {lyrics.length === 0 ? (
                  <div className="rounded-md border border-border bg-muted/50 px-4 py-8 text-center space-y-2.5">
                    <p className="text-sm font-medium text-foreground">Belum ada baris lirik dimuat</p>
                    <p className="text-xs text-muted-foreground">
                      Gunakan tab Auto-Sync untuk mengambil lirik otomatis, atau tempel teks di tab Teks / .LRC.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2 pt-1">
                      <Button size="sm" onClick={() => setActiveTab("auto")}>
                        Buka Auto-Sync
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => setActiveTab("input")}>
                        Tempel Lirik
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Active Line Spotlight */}
                    <div className="studio-deck rounded-md border border-border bg-deck p-3.5 sm:p-4 space-y-3.5">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 space-y-1">
                          <span className="flex items-center gap-2 text-[11px] font-semibold tracking-wider text-muted-foreground">
                            {isLiveFollowing && isPlaying && (
                              <span
                                aria-hidden="true"
                                className="h-2 w-2 shrink-0 rounded-full bg-primary"
                              />
                            )}
                            <span>
                              {isLiveFollowing && isPlaying
                                ? `SEDANG DIPUTAR · BARIS #${displayedIndex + 1} DARI ${lyrics.length}`
                                : `BARIS AKTIF #${displayedIndex + 1} DARI ${lyrics.length}`}
                            </span>
                          </span>
                          <p className="text-base font-semibold text-foreground break-words">
                            {displayedLine?.text ?? ""}
                          </p>
                          {isLiveFollowing && nextLine && (
                            <p className="text-xs text-muted-foreground truncate">
                              Berikutnya: {nextLine.text}
                            </p>
                          )}
                        </div>
                        <Button
                          onClick={stampActiveLyric}
                          disabled={!hasAudio}
                          size="lg"
                          className="w-full sm:w-auto sm:shrink-0"
                        >
                          <Clock className="h-4 w-4" aria-hidden="true" />
                          <span className="font-mono tabular-nums">
                            Set ({formatTimeDisplay(currentTime)})
                          </span>
                        </Button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5 text-xs text-muted-foreground">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Keyboard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Pintasan:</span>
                          <kbd className="rounded-sm border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                            Space
                          </kbd>
                          <span>atau</span>
                          <kbd className="rounded-sm border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                            Enter
                          </kbd>
                          <span>(fokus di luar input/tombol)</span>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={resetAllTimestamps}
                          disabled={syncedCount === 0}
                          className="min-h-9 px-2.5"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Reset Waktu</span>
                        </Button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 rounded-md border border-border bg-muted/40 px-3.5 py-2.5 sm:grid-cols-2">
                      <div className="flex min-h-10 items-center gap-2.5">
                        <Switch
                          id="auto-follow-playback-switch"
                          checked={autoFollowPlayback}
                          onCheckedChange={setAutoFollowPlayback}
                        />
                        <Label htmlFor="auto-follow-playback-switch" className="text-xs sm:text-sm font-normal">
                          Ikuti musik otomatis
                        </Label>
                      </div>

                      <div className="flex min-h-10 items-center gap-2.5">
                        <Switch
                          id="auto-adjust-trim-switch"
                          checked={autoAdjustToTrim}
                          onCheckedChange={setAutoAdjustToTrim}
                        />
                        <Label htmlFor="auto-adjust-trim-switch" className="text-xs sm:text-sm font-normal">
                          Auto-Adjust (-{formatTimeDisplay(startTime)})
                        </Label>
                      </div>

                      <div className="flex min-h-10 items-center gap-2.5">
                        <Switch
                          id="exclude-outside-trim-switch"
                          checked={excludeOutsideTrim}
                          onCheckedChange={setExcludeOutsideTrim}
                        />
                        <Label htmlFor="exclude-outside-trim-switch" className="text-xs sm:text-sm font-normal">
                          Saring di luar rentang trim
                        </Label>
                      </div>

                      <div className="flex min-h-10 items-center gap-2.5">
                        <Switch
                          id="tap-shortcut-switch"
                          checked={tapShortcutsEnabled}
                          onCheckedChange={setTapShortcutsEnabled}
                        />
                        <Label
                          htmlFor="tap-shortcut-switch"
                          className="text-xs sm:text-sm font-normal text-muted-foreground"
                        >
                          Pintasan Space / Enter
                        </Label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5 sm:col-span-2">
                        <span className="text-xs font-medium text-foreground">
                          Geser semua timestamp (offset global):
                        </span>
                        <div role="group" aria-label="Geser seluruh timestamp lirik" className="inline-flex flex-wrap items-center gap-1.5">
                          {([-0.5, -0.1, 0.1, 0.5] as const).map((delta) => (
                            <button
                              key={delta}
                              type="button"
                              disabled={syncedCount === 0}
                              onClick={() => shiftAllTimestamps(delta)}
                              className="min-h-9 rounded-md border border-input bg-card px-2.5 font-mono text-xs font-semibold tabular-nums text-foreground transition-colors hover:bg-muted disabled:opacity-40"
                            >
                              {delta > 0 ? `+${delta}d` : `${delta}d`}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {!hasAudio && (
                      <p className="text-xs text-warning-text">
                        Muat audio terlebih dahulu agar tombol Set mencatat waktu pemutaran. Input detik manual tetap bisa digunakan.
                      </p>
                    )}

                    <ul
                      ref={listRef}
                      className="relative space-y-2 max-h-[420px] overflow-y-auto pr-1"
                      aria-label="Daftar baris lirik"
                    >
                      {lyrics.map((line, idx) => {
                        const isActive = idx === displayedIndex;
                        const isCurrentlyPlayingLine = idx === playingLyricIndex && isPlaying;
                        const isOutsideTrim =
                          line.time !== null &&
                          (line.time < startTime - 0.001 || line.time > endTime + 0.001);
                        const adjustedTime =
                          line.time !== null ? Math.max(0, line.time - startTime) : null;

                        return (
                          <li
                            key={line.id}
                            ref={(el) => {
                              if (el) {
                                rowRefs.current.set(idx, el);
                              } else {
                                rowRefs.current.delete(idx);
                              }
                            }}
                            aria-current={isCurrentlyPlayingLine ? "true" : undefined}
                            className={cn(
                              "flex flex-col gap-2.5 rounded-md border p-3 transition-colors sm:flex-row sm:items-center sm:justify-between",
                              isActive
                                ? "border-primary border-l-4 border-l-primary bg-accent-soft/60"
                                : "border-border bg-background"
                            )}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setActiveLyricIndex(idx);
                                if (line.time !== null && hasAudio) {
                                  requestSeek(line.time);
                                }
                              }}
                              aria-pressed={isActive}
                              className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                            >
                              <span
                                className={cn(
                                  "mt-0.5 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-sm px-1 text-xs font-mono tabular-nums font-semibold",
                                  isActive
                                    ? "bg-primary text-primary-foreground"
                                    : "bg-muted text-muted-foreground"
                                )}
                              >
                                {idx + 1}
                              </span>
                              <span className="min-w-0 flex-1 space-y-1">
                                <span className="block text-sm font-medium text-foreground break-words">
                                  {line.text}
                                </span>
                                {line.time !== null && (
                                  <span className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-muted-foreground">
                                    {autoAdjustToTrim && (
                                      <span>
                                        Hasil trim:{" "}
                                        <strong className="text-accent-text">
                                          {formatTimeDisplay(adjustedTime ?? 0)}
                                        </strong>
                                      </span>
                                    )}
                                    {isCurrentlyPlayingLine && (
                                      <span className="inline-flex items-center gap-1 rounded-sm border border-primary bg-accent-soft px-1.5 py-0.5 font-sans text-accent-text font-medium">
                                        <Play className="h-3 w-3 shrink-0" aria-hidden="true" />
                                        Sedang diputar
                                      </span>
                                    )}
                                    {isOutsideTrim && autoAdjustToTrim && (
                                      <span className="inline-flex items-center gap-1 rounded-sm border border-warning-border bg-warning-bg px-1.5 py-0.5 font-sans text-warning-text">
                                        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                        Di luar trim
                                      </span>
                                    )}
                                  </span>
                                )}
                              </span>
                            </button>

                            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                              <LyricTimeField
                                line={line}
                                index={idx}
                                disabled={false}
                                onCommit={setLyricTime}
                              />
                              <Button
                                variant="outline"
                                size="icon"
                                disabled={!hasAudio || line.time === null}
                                onClick={() => {
                                  if (line.time !== null) requestSeek(line.time);
                                }}
                                aria-label={`Putar dari timestamp baris ${idx + 1}`}
                                title="Loncat ke timestamp ini"
                              >
                                <Play className="h-4 w-4" aria-hidden="true" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                disabled={line.time === null}
                                onClick={() => clearLyricTime(line.id)}
                                aria-label={`Hapus timestamp baris ${idx + 1}`}
                                title="Hapus timestamp"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
              </div>
            )}

            {/* TAB 4: LYRIC VIDEO CANVAS PREVIEW & MP4 RENDER */}
            {activeTab === "canvas" && (
              <div
                id="lyric-panel-canvas"
                role="tabpanel"
                aria-labelledby="lyric-tab-canvas"
              >
                <LyricCanvasPreview />
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
