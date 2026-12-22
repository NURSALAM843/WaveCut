"use client";

import * as React from "react";
import type WaveSurfer from "wavesurfer.js";
import type RegionsPluginType from "wavesurfer.js/dist/plugins/regions.esm.js";
import type { Region } from "wavesurfer.js/dist/plugins/regions.esm.js";
import {
  AlertCircle,
  AudioWaveform,
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  Keyboard,
  Loader2,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  SkipBack,
  Trash2,
  Unlock,
} from "lucide-react";
import { useAudioStore } from "@/store/useAudioStore";
import { clampTime, formatTimeDisplay, parseTimeInput } from "@/lib/time";
import { MIN_TRIM_DURATION_SECONDS } from "@/lib/validation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

const DURATION_PRESETS = [10, 15, 20, 30, 60] as const;
const ZOOM_LEVELS = [1, 2, 4] as const;

function readWaveformColors() {
  if (typeof window === "undefined") {
    return {
      waveColor: "#586073",
      progressColor: "#E88D2A",
      regionColor: "rgba(232, 141, 42, 0.22)",
    };
  }
  const styles = getComputedStyle(document.documentElement);
  return {
    waveColor: styles.getPropertyValue("--wave-base").trim() || "#586073",
    progressColor: styles.getPropertyValue("--wave-progress").trim() || "#E88D2A",
    regionColor: styles.getPropertyValue("--wave-region").trim() || "rgba(232, 141, 42, 0.22)",
  };
}

export function AudioTrimmer() {
  const audioUrl = useAudioStore((s) => s.audioUrl);
  const title = useAudioStore((s) => s.title);
  const duration = useAudioStore((s) => s.duration);
  const currentTime = useAudioStore((s) => s.currentTime);
  const isPlaying = useAudioStore((s) => s.isPlaying);
  const isLoopingRegion = useAudioStore((s) => s.isLoopingRegion);
  const startTime = useAudioStore((s) => s.startTime);
  const endTime = useAudioStore((s) => s.endTime);
  const lockedDuration = useAudioStore((s) => s.lockedDuration);
  const seekRequest = useAudioStore((s) => s.seekRequest);
  const playbackSpeed = useAudioStore((s) => s.audioEffects.playbackSpeed);
  const pitchSemitones = useAudioStore((s) => s.audioEffects.pitchSemitones);
  const clips = useAudioStore((s) => s.clips);

  const setDuration = useAudioStore((s) => s.setDuration);
  const setCurrentTime = useAudioStore((s) => s.setCurrentTime);
  const setIsPlaying = useAudioStore((s) => s.setIsPlaying);
  const setIsLoopingRegion = useAudioStore((s) => s.setIsLoopingRegion);
  const setTrimRange = useAudioStore((s) => s.setTrimRange);
  const setLockedDuration = useAudioStore((s) => s.setLockedDuration);
  const applyDurationPreset = useAudioStore((s) => s.applyDurationPreset);
  const nudgeTrimRange = useAudioStore((s) => s.nudgeTrimRange);
  const setStartFromPlayhead = useAudioStore((s) => s.setStartFromPlayhead);
  const setEndFromPlayhead = useAudioStore((s) => s.setEndFromPlayhead);
  const resetTrimRange = useAudioStore((s) => s.resetTrimRange);
  const addClip = useAudioStore((s) => s.addClip);
  const renameClip = useAudioStore((s) => s.renameClip);
  const removeClip = useAudioStore((s) => s.removeClip);
  const selectClip = useAudioStore((s) => s.selectClip);

  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const wsRef = React.useRef<WaveSurfer | null>(null);
  const regionRef = React.useRef<Region | null>(null);
  const playingSelectionRef = React.useRef(false);
  const isSyncingRegionRef = React.useRef(false);
  const isDraggingRegionRef = React.useRef(false);

  const [isWaveLoading, setIsWaveLoading] = React.useState(false);
  const [waveError, setWaveError] = React.useState<string | null>(null);
  const [isReady, setIsReady] = React.useState(false);
  const [isPlayingSelection, setIsPlayingSelection] = React.useState(false);
  const [zoomLevel, setZoomLevel] = React.useState<(typeof ZOOM_LEVELS)[number]>(1);

  const [startDraft, setStartDraft] = React.useState("00:00.00");
  const [isEditingStart, setIsEditingStart] = React.useState(false);
  const [endDraft, setEndDraft] = React.useState("00:00.00");
  const [isEditingEnd, setIsEditingEnd] = React.useState(false);
  const [customDurationDraft, setCustomDurationDraft] = React.useState("");
  const [clipNameDraft, setClipNameDraft] = React.useState("");
  const [controlError, setControlError] = React.useState<string | null>(null);

  const startInputValue = isEditingStart ? startDraft : formatTimeDisplay(startTime);
  const endInputValue = isEditingEnd ? endDraft : formatTimeDisplay(endTime);
  const clipDuration = Math.max(0, endTime - startTime);

  React.useEffect(() => {
    const container = containerRef.current;
    if (!audioUrl || !container) {
      setIsReady(false);
      setIsWaveLoading(false);
      setWaveError(null);
      return;
    }

    let cancelled = false;
    let instance: WaveSurfer | null = null;
    let regionsPlugin: ReturnType<typeof RegionsPluginType.create> | null = null;
    let observer: MutationObserver | null = null;

    setIsReady(false);
    setIsWaveLoading(true);
    setWaveError(null);
    setControlError(null);
    setZoomLevel(1);
    playingSelectionRef.current = false;
    setIsPlayingSelection(false);

    const init = async () => {
      try {
        const [{ default: WaveSurferLib }, { default: RegionsPluginLib }] = await Promise.all([
          import("wavesurfer.js"),
          import("wavesurfer.js/dist/plugins/regions.esm.js"),
        ]);

        if (cancelled || !containerRef.current) return;

        const colors = readWaveformColors();
        regionsPlugin = RegionsPluginLib.create();

        instance = WaveSurferLib.create({
          container: containerRef.current,
          url: audioUrl,
          height: 124,
          waveColor: colors.waveColor,
          progressColor: colors.progressColor,
          cursorColor: colors.progressColor,
          cursorWidth: 2,
          barWidth: 2,
          barGap: 2,
          barRadius: 2,
          normalize: true,
          plugins: [regionsPlugin],
        });

        wsRef.current = instance;

        instance.on("ready", (decodedDuration) => {
          if (cancelled || !regionsPlugin || !instance) return;
          setDuration(decodedDuration);
          setIsWaveLoading(false);
          setIsReady(true);

          const state = useAudioStore.getState();
          instance.setPlaybackRate(
            state.audioEffects.playbackSpeed,
            state.audioEffects.pitchSemitones === 0
          );

          regionsPlugin.clearRegions();
          const currentColors = readWaveformColors();
          const initialStart = clampTime(state.startTime, 0, decodedDuration);
          const initialEnd =
            state.endTime > initialStart && state.endTime <= decodedDuration
              ? state.endTime
              : decodedDuration;

          const region = regionsPlugin.addRegion({
            id: "trim-region",
            start: initialStart,
            end: initialEnd,
            color: currentColors.regionColor,
            drag: true,
            resize: state.lockedDuration === null,
            minLength: Math.min(MIN_TRIM_DURATION_SECONDS, decodedDuration),
          });
          regionRef.current = region;

          region.on("update", () => {
            if (!isSyncingRegionRef.current) {
              isDraggingRegionRef.current = true;
            }
          });

          region.on("update-end", () => {
            isDraggingRegionRef.current = false;
            if (isSyncingRegionRef.current) return;

            const latest = useAudioStore.getState();
            const maxDur = decodedDuration;
            let nextStart = Number(clampTime(region.start, 0, maxDur).toFixed(3));
            let nextEnd = Number(clampTime(region.end, nextStart, maxDur).toFixed(3));

            if (latest.lockedDuration !== null) {
              const targetLen = Math.min(latest.lockedDuration, maxDur);
              if (nextStart + targetLen <= maxDur) {
                nextEnd = Number((nextStart + targetLen).toFixed(3));
              } else {
                nextEnd = Number(maxDur.toFixed(3));
                nextStart = Number(Math.max(0, maxDur - targetLen).toFixed(3));
              }
              isSyncingRegionRef.current = true;
              try {
                region.setOptions({ start: nextStart, end: nextEnd });
              } finally {
                isSyncingRegionRef.current = false;
              }
            }

            setTrimRange(nextStart, nextEnd);
            setControlError(null);
          });
        });

        instance.on("timeupdate", (time) => {
          if (cancelled) return;
          setCurrentTime(time);

          if (playingSelectionRef.current && instance) {
            const state = useAudioStore.getState();
            if (time >= state.endTime - 0.02) {
              if (state.isLoopingRegion) {
                instance.setTime(state.startTime);
              } else {
                instance.pause();
                instance.setTime(state.startTime);
                playingSelectionRef.current = false;
                setIsPlayingSelection(false);
              }
            }
          }
        });

        instance.on("play", () => {
          if (!cancelled) setIsPlaying(true);
        });

        instance.on("pause", () => {
          if (!cancelled) setIsPlaying(false);
        });

        instance.on("finish", () => {
          if (cancelled) return;
          const state = useAudioStore.getState();
          if (playingSelectionRef.current && state.isLoopingRegion && instance) {
            instance.setTime(state.startTime);
            void instance.play();
            return;
          }
          playingSelectionRef.current = false;
          setIsPlayingSelection(false);
          setIsPlaying(false);
        });

        instance.on("error", (err) => {
          if (cancelled) return;
          const message = err instanceof Error ? err.message : String(err);
          if (message.toLowerCase().includes("abort")) return;
          setWaveError(
            `Gagal menampilkan waveform audio (${message}). Pastikan berkas audio tidak rusak.`
          );
          setIsWaveLoading(false);
        });

        observer = new MutationObserver(() => {
          if (!instance) return;
          const updated = readWaveformColors();
          instance.setOptions({
            waveColor: updated.waveColor,
            progressColor: updated.progressColor,
            cursorColor: updated.progressColor,
          });
          if (regionRef.current) {
            regionRef.current.setOptions({ color: updated.regionColor });
          }
        });

        observer.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["class"],
        });
      } catch (err) {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : String(err);
        setWaveError(`Gagal memuat mesin waveform: ${message}`);
        setIsWaveLoading(false);
      }
    };

    void init();

    return () => {
      cancelled = true;
      observer?.disconnect();
      regionRef.current = null;
      if (wsRef.current) {
        try {
          wsRef.current.destroy();
        } catch {
          // ignore cleanup abort errors in React strict mode
        }
        wsRef.current = null;
      }
    };
  }, [audioUrl, setDuration, setCurrentTime, setIsPlaying, setTrimRange]);

  // Sync WaveSurfer live playback rate with audioEffects
  React.useEffect(() => {
    if (!wsRef.current || !isReady) return;
    wsRef.current.setPlaybackRate(playbackSpeed, pitchSemitones === 0);
  }, [playbackSpeed, pitchSemitones, isReady]);

  // Keep region synchronized when store startTime/endTime/lockedDuration change
  React.useEffect(() => {
    const region = regionRef.current;
    if (!region || !isReady || isDraggingRegionRef.current) return;

    const startDiff = Math.abs(region.start - startTime);
    const endDiff = Math.abs(region.end - endTime);
    isSyncingRegionRef.current = true;
    try {
      region.setOptions({
        ...(startDiff > 0.005 || endDiff > 0.005 ? { start: startTime, end: endTime } : {}),
        resize: lockedDuration === null,
      });
    } finally {
      isSyncingRegionRef.current = false;
    }
  }, [startTime, endTime, lockedDuration, isReady]);

  // Apply external seek requests (e.g. clicking a lyric row or clip)
  React.useEffect(() => {
    if (!seekRequest || !wsRef.current || !isReady) return;
    wsRef.current.setTime(seekRequest.time);
  }, [seekRequest, isReady]);

  // Video-editor keyboard shortcuts: I (In), O (Out), J (-5s), K (Play/Pause), L (+5s)
  React.useEffect(() => {
    if (!isReady) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target.isContentEditable
        ) {
          return;
        }
      }

      const key = event.key.toLowerCase();
      if (key === "i") {
        event.preventDefault();
        setStartFromPlayhead();
      } else if (key === "o") {
        event.preventDefault();
        setEndFromPlayhead();
      } else if (key === "j") {
        event.preventDefault();
        if (wsRef.current) {
          const next = clampTime(useAudioStore.getState().currentTime - 5, 0, duration);
          wsRef.current.setTime(next);
          setCurrentTime(next);
        }
      } else if (key === "l") {
        event.preventDefault();
        if (wsRef.current) {
          const next = clampTime(useAudioStore.getState().currentTime + 5, 0, duration);
          wsRef.current.setTime(next);
          setCurrentTime(next);
        }
      } else if (key === "k") {
        event.preventDefault();
        if (wsRef.current) {
          playingSelectionRef.current = false;
          setIsPlayingSelection(false);
          void wsRef.current.playPause();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isReady, duration, setCurrentTime, setStartFromPlayhead, setEndFromPlayhead]);

  const handleZoomChange = (nextZoom: (typeof ZOOM_LEVELS)[number]) => {
    setZoomLevel(nextZoom);
    if (!wsRef.current || !isReady) return;
    wsRef.current.zoom(nextZoom === 1 ? 0 : nextZoom * 45);
  };

  const handleApplyPreset = (seconds: number) => {
    if (!isReady || duration <= 0) return;
    if (seconds > duration) {
      setControlError(
        `Durasi audio (${formatTimeDisplay(duration)}) lebih pendek dari preset ${seconds} detik.`
      );
      return;
    }
    setControlError(null);
    applyDurationPreset(seconds, { anchor: "start", lock: true });
    if (wsRef.current) {
      const latest = useAudioStore.getState();
      wsRef.current.setTime(latest.startTime);
    }
  };

  const handleApplyCustomDuration = () => {
    if (!isReady || duration <= 0) return;
    const cleaned = customDurationDraft.trim().replace(",", ".");
    const parsed = Number(cleaned);
    if (!cleaned || !Number.isFinite(parsed) || parsed < MIN_TRIM_DURATION_SECONDS) {
      setControlError(
        `Masukkan durasi kustom minimal ${MIN_TRIM_DURATION_SECONDS.toFixed(1)} detik (contoh: 12 atau 45.5).`
      );
      return;
    }
    if (parsed > duration) {
      setControlError(
        `Durasi kustom ${parsed} detik melebihi panjang audio (${duration.toFixed(1)} detik).`
      );
      return;
    }
    setControlError(null);
    applyDurationPreset(parsed, { anchor: "start", lock: true });
    setCustomDurationDraft(String(Number(parsed.toFixed(1))));
  };

  const handleToggleLock = () => {
    if (!isReady) return;
    if (lockedDuration !== null) {
      setLockedDuration(null);
    } else {
      setLockedDuration(Number(Math.max(MIN_TRIM_DURATION_SECONDS, clipDuration).toFixed(3)));
    }
  };

  const commitStartInput = () => {
    const raw = startDraft;
    setIsEditingStart(false);
    const parsed = parseTimeInput(raw);
    if (parsed === null) {
      setControlError("Format waktu mulai tidak valid. Gunakan detik (misal 12.5) atau mm:ss.ms.");
      return;
    }

    if (lockedDuration !== null) {
      const targetLen = Math.min(lockedDuration, duration);
      const maxStart = Math.max(0, duration - targetLen);
      const nextStart = clampTime(parsed, 0, maxStart);
      const nextEnd = Math.min(duration, nextStart + targetLen);
      setControlError(null);
      setTrimRange(nextStart, nextEnd);
      return;
    }

    const maxStart = Math.max(0, endTime - MIN_TRIM_DURATION_SECONDS);
    if (parsed >= endTime) {
      setControlError("Waktu mulai harus lebih kecil dari waktu selesai.");
      return;
    }
    setControlError(null);
    setTrimRange(clampTime(parsed, 0, maxStart), endTime);
  };

  const commitEndInput = () => {
    const raw = endDraft;
    setIsEditingEnd(false);
    const parsed = parseTimeInput(raw);
    if (parsed === null) {
      setControlError("Format waktu selesai tidak valid. Gunakan detik (misal 45.2) atau mm:ss.ms.");
      return;
    }

    if (lockedDuration !== null) {
      const targetLen = Math.min(lockedDuration, duration);
      const clampedEnd = clampTime(parsed, targetLen, duration);
      const nextStart = Math.max(0, clampedEnd - targetLen);
      setControlError(null);
      setTrimRange(nextStart, clampedEnd);
      return;
    }

    const minEnd = Math.min(duration, startTime + MIN_TRIM_DURATION_SECONDS);
    if (parsed <= startTime) {
      setControlError("Waktu selesai harus lebih besar dari waktu mulai.");
      return;
    }
    setControlError(null);
    setTrimRange(startTime, clampTime(parsed, minEnd, duration));
  };

  const handleTogglePlay = () => {
    if (!wsRef.current || !isReady) return;
    playingSelectionRef.current = false;
    setIsPlayingSelection(false);
    void wsRef.current.playPause();
  };

  const handlePlaySelection = () => {
    if (!wsRef.current || !isReady) return;
    if (isPlaying && playingSelectionRef.current) {
      wsRef.current.pause();
      playingSelectionRef.current = false;
      setIsPlayingSelection(false);
      return;
    }
    playingSelectionRef.current = true;
    setIsPlayingSelection(true);
    wsRef.current.setTime(startTime);
    void wsRef.current.play();
  };

  const handleJumpToStart = () => {
    if (!wsRef.current || !isReady) return;
    wsRef.current.setTime(startTime);
    setCurrentTime(startTime);
  };

  const handleResetTrim = () => {
    resetTrimRange();
    setCustomDurationDraft("");
    setControlError(null);
  };

  const handleSaveClip = () => {
    if (!isReady || clipDuration < MIN_TRIM_DURATION_SECONDS) return;
    addClip(clipNameDraft);
    setClipNameDraft("");
  };

  const rulerMarks = React.useMemo(() => {
    if (duration <= 0) return [];
    return [0, 0.25, 0.5, 0.75, 1].map((ratio) => formatTimeDisplay(duration * ratio));
  }, [duration]);

  const isFullSelected =
    duration > 0 && Math.abs(startTime) < 0.05 && Math.abs(endTime - duration) < 0.05;

  return (
    <Card className="studio-chassis studio-faceplate border-border">
      <CardHeader className="pb-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1 min-w-0">
            <CardTitle className="flex items-center gap-2 text-lg sm:text-xl">
              <Scissors className="h-5 w-5 shrink-0 text-accent-text" aria-hidden="true" />
              <span>Meja Waveform &amp; Potong Audio</span>
            </CardTitle>
            <CardDescription className="truncate">
              {audioUrl
                ? `Pilih preset 10, 20, atau 30 detik, simpan multi-klip, atau geser area pada ${title}.`
                : "Muat berkas audio lokal atau URL YouTube untuk membuka waveform dan preset potong cepat."}
            </CardDescription>
          </div>

          {isReady && (
            <div
              className="grid grid-cols-3 divide-x divide-border rounded-md border border-border bg-deck studio-deck"
              aria-label="Penghitung waktu audio"
            >
              <div className="px-3 py-2 sm:px-4">
                <span className="block text-[10px] font-semibold tracking-wider text-muted-foreground">
                  POSISI
                </span>
                <span className="block font-mono text-sm sm:text-base font-semibold tabular-nums text-foreground">
                  {formatTimeDisplay(currentTime)}
                </span>
              </div>
              <div className="px-3 py-2 sm:px-4">
                <span className="block text-[10px] font-semibold tracking-wider text-muted-foreground">
                  DURASI POTONG
                </span>
                <span className="block font-mono text-sm sm:text-base font-semibold tabular-nums text-accent-text">
                  {formatTimeDisplay(clipDuration)}
                </span>
              </div>
              <div className="px-3 py-2 sm:px-4">
                <span className="block text-[10px] font-semibold tracking-wider text-muted-foreground">
                  TOTAL
                </span>
                <span className="block font-mono text-sm sm:text-base font-semibold tabular-nums text-foreground">
                  {formatTimeDisplay(duration)}
                </span>
              </div>
            </div>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {!audioUrl ? (
          <div className="studio-deck flex flex-col items-center justify-center gap-2.5 rounded-md border border-border bg-deck px-4 py-14 text-center">
            <AudioWaveform className="h-9 w-9 text-muted-foreground" aria-hidden="true" />
            <p className="text-sm font-semibold text-foreground">Belum ada audio dimuat</p>
            <p className="max-w-md text-xs text-muted-foreground leading-relaxed">
              Unggah berkas .mp3, .wav, .m4a, atau .ogg pada panel Sumber Audio di atas untuk menampilkan waveform dan mengaktifkan preset potong 10, 20, atau 30 detik.
            </p>
          </div>
        ) : (
          <>
            {/* Recessed Waveform Deck */}
            <div className="studio-deck rounded-md border border-border bg-deck p-3 sm:p-4 space-y-2.5">
              {isReady && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    {lockedDuration !== null ? (
                      <>
                        <Lock className="h-3.5 w-3.5 shrink-0 text-accent-text" aria-hidden="true" />
                        <span>
                          Jendela terkunci di{" "}
                          <strong className="font-mono tabular-nums text-accent-text">
                            {Number(lockedDuration.toFixed(1))} dtk
                          </strong>
                          . Geser area pada waveform untuk memindahkan klip.
                        </span>
                      </>
                    ) : (
                      <>
                        <Unlock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span>Tarik tepi kiri atau kanan untuk mengatur panjang potongan bebas.</span>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {Math.abs(playbackSpeed - 1) >= 0.01 && (
                      <span className="rounded-sm border border-primary bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent-text">
                        {playbackSpeed.toFixed(2)}x
                      </span>
                    )}
                    <div
                      role="group"
                      aria-label="Tingkat zoom waveform"
                      className="inline-flex items-center gap-1 rounded-sm border border-border bg-card p-0.5"
                    >
                      {ZOOM_LEVELS.map((level) => (
                        <button
                          key={level}
                          type="button"
                          aria-pressed={zoomLevel === level}
                          onClick={() => handleZoomChange(level)}
                          className={cn(
                            "min-h-8 min-w-10 rounded-sm px-2 text-xs font-mono font-semibold transition-colors",
                            zoomLevel === level
                              ? "bg-primary text-primary-foreground"
                              : "text-muted-foreground hover:text-foreground hover:bg-muted"
                          )}
                        >
                          {level}x
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {isWaveLoading && (
                <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Memuat dan menganalisis waveform audio...</span>
                </div>
              )}

              <div
                ref={containerRef}
                aria-label="Visualisasi waveform audio"
                className={isWaveLoading ? "hidden" : "w-full overflow-x-auto"}
              />

              {isReady && rulerMarks.length > 0 && (
                <div
                  aria-hidden="true"
                  className="flex items-center justify-between border-t border-border/70 pt-1.5 font-mono text-[11px] tabular-nums text-muted-foreground"
                >
                  {rulerMarks.map((mark, idx) => (
                    <span key={`${mark}-${idx}`}>{mark}</span>
                  ))}
                </div>
              )}
            </div>

            {waveError && (
              <Alert variant="error">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{waveError}</span>
              </Alert>
            )}

            {/* Quick Cut Duration Presets Bar */}
            <div className="rounded-md border border-border bg-muted/40 p-3.5 sm:p-4 space-y-3.5">
              <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-foreground">Potong Cepat</span>
                    <span className="text-xs text-muted-foreground">
                      Pilih panjang klip lalu geser jendela ke bagian lagu yang diinginkan.
                    </span>
                  </div>
                  <div
                    role="group"
                    aria-label="Preset durasi potong audio"
                    className="flex flex-wrap items-center gap-2"
                  >
                    {DURATION_PRESETS.map((preset) => {
                      const tooLong = duration > 0 && preset > duration;
                      const isActive =
                        isReady && !tooLong && Math.abs(clipDuration - preset) < 0.06;

                      return (
                        <button
                          key={preset}
                          type="button"
                          disabled={!isReady || tooLong}
                          aria-pressed={isActive}
                          onClick={() => handleApplyPreset(preset)}
                          title={
                            tooLong
                              ? `Audio lebih pendek dari ${preset} detik`
                              : `Atur potongan tepat ${preset} detik`
                          }
                          className={cn(
                            "min-h-11 min-w-18 rounded-md border px-3.5 text-sm font-mono font-semibold tabular-nums transition-colors disabled:opacity-40",
                            isActive
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-input bg-card text-foreground hover:bg-accent-soft hover:border-primary"
                          )}
                        >
                          {preset} dtk
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      disabled={!isReady}
                      aria-pressed={isFullSelected && lockedDuration === null}
                      onClick={handleResetTrim}
                      className={cn(
                        "min-h-11 rounded-md border px-3.5 text-sm font-semibold transition-colors disabled:opacity-40",
                        isFullSelected && lockedDuration === null
                          ? "border-primary bg-accent-soft text-accent-text"
                          : "border-input bg-card text-foreground hover:bg-muted"
                      )}
                    >
                      Penuh
                    </button>
                  </div>
                </div>

                {/* Custom Duration Input */}
                <div className="flex flex-col gap-1.5 sm:flex-row sm:items-end xl:shrink-0">
                  <div className="space-y-1">
                    <Label htmlFor="custom-duration-input" className="text-xs font-semibold">
                      Durasi kustom (detik)
                    </Label>
                    <Input
                      id="custom-duration-input"
                      type="number"
                      min={0.2}
                      step="0.5"
                      inputMode="decimal"
                      placeholder="Contoh: 25"
                      value={customDurationDraft}
                      disabled={!isReady}
                      onChange={(e) => {
                        setCustomDurationDraft(e.target.value);
                        if (controlError) setControlError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleApplyCustomDuration();
                        }
                      }}
                      className="w-full sm:w-36 font-mono tabular-nums"
                    />
                  </div>
                  <Button
                    variant="secondary"
                    disabled={!isReady || customDurationDraft.trim().length === 0}
                    onClick={handleApplyCustomDuration}
                    className="sm:shrink-0"
                  >
                    Terapkan
                  </Button>
                </div>
              </div>

              {/* Sliding Window Lock & Nudge Controls */}
              <div className="flex flex-col gap-3 border-t border-border/70 pt-3 md:flex-row md:items-center md:justify-between">
                <div className="flex min-h-11 items-center gap-2.5">
                  <Switch
                    id="lock-duration-switch"
                    checked={lockedDuration !== null}
                    onCheckedChange={() => handleToggleLock()}
                    disabled={!isReady}
                  />
                  <Label
                    htmlFor="lock-duration-switch"
                    className="text-xs sm:text-sm font-normal text-foreground"
                  >
                    Kunci durasi (geser jendela)
                  </Label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!isReady}
                    onClick={setStartFromPlayhead}
                    className="min-h-10"
                  >
                    Mulai dari Playhead
                  </Button>

                  <div
                    role="group"
                    aria-label="Geser posisi rentang potong"
                    className="inline-flex items-center gap-1"
                  >
                    {([-5, -1, 1, 5] as const).map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        disabled={!isReady}
                        onClick={() => nudgeTrimRange(delta)}
                        aria-label={`Geser rentang potong ${delta > 0 ? "maju" : "mundur"} ${Math.abs(delta)} detik`}
                        className="inline-flex min-h-10 items-center gap-0.5 rounded-md border border-input bg-card px-2.5 text-xs font-mono font-semibold tabular-nums text-foreground transition-colors hover:bg-muted disabled:opacity-40"
                      >
                        {delta < 0 && <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />}
                        <span>{delta > 0 ? `+${delta}d` : `${delta}d`}</span>
                        {delta > 0 && <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Transport & Precision Time Inputs */}
            <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  variant="outline"
                  size="icon"
                  disabled={!isReady}
                  onClick={handleJumpToStart}
                  aria-label="Lompat ke awal potongan"
                  title="Lompat ke awal potongan"
                >
                  <SkipBack className="h-4 w-4" aria-hidden="true" />
                </Button>

                <Button onClick={handleTogglePlay} disabled={!isReady}>
                  {isPlaying && !isPlayingSelection ? (
                    <>
                      <Pause className="h-4 w-4" aria-hidden="true" />
                      <span>Jeda</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" aria-hidden="true" />
                      <span>Putar Audio</span>
                    </>
                  )}
                </Button>

                <Button variant="secondary" onClick={handlePlaySelection} disabled={!isReady}>
                  {isPlaying && isPlayingSelection ? (
                    <>
                      <Pause className="h-4 w-4" aria-hidden="true" />
                      <span>Hentikan Seleksi</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" aria-hidden="true" />
                      <span>Putar Seleksi</span>
                    </>
                  )}
                </Button>

                <Button variant="outline" onClick={handleResetTrim} disabled={!isReady}>
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>Reset</span>
                </Button>

                <div className="flex min-h-11 items-center gap-2.5 pl-1">
                  <Switch
                    id="loop-region-switch"
                    checked={isLoopingRegion}
                    onCheckedChange={setIsLoopingRegion}
                    disabled={!isReady}
                  />
                  <Label
                    htmlFor="loop-region-switch"
                    className="text-sm font-normal text-muted-foreground"
                  >
                    Loop seleksi
                  </Label>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:w-auto xl:min-w-[360px]">
                <div className="space-y-1.5">
                  <Label htmlFor="trim-start-input">Waktu Mulai (mm:ss.ms / detik)</Label>
                  <Input
                    id="trim-start-input"
                    value={startInputValue}
                    disabled={!isReady}
                    onFocus={() => {
                      setStartDraft(formatTimeDisplay(startTime));
                      setIsEditingStart(true);
                    }}
                    onChange={(e) => setStartDraft(e.target.value)}
                    onBlur={commitStartInput}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitStartInput();
                        (e.currentTarget as HTMLInputElement).blur();
                      }
                    }}
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="trim-end-input">Waktu Selesai (mm:ss.ms / detik)</Label>
                  <Input
                    id="trim-end-input"
                    value={endInputValue}
                    disabled={!isReady}
                    onFocus={() => {
                      setEndDraft(formatTimeDisplay(endTime));
                      setIsEditingEnd(true);
                    }}
                    onChange={(e) => setEndDraft(e.target.value)}
                    onBlur={commitEndInput}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitEndInput();
                        (e.currentTarget as HTMLInputElement).blur();
                      }
                    }}
                    className="font-mono tabular-nums"
                  />
                </div>
              </div>
            </div>

            {/* Multi-Clip Manager & Shortcut Hint */}
            <div className="flex flex-col gap-3 rounded-md border border-border bg-background p-3.5">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center flex-1 min-w-0">
                  <Label htmlFor="save-clip-name" className="text-xs font-semibold shrink-0">
                    Multi-Klip ({clips.length})
                  </Label>
                  <Input
                    id="save-clip-name"
                    placeholder={`Nama klip (misal: Reff)`}
                    value={clipNameDraft}
                    disabled={!isReady}
                    onChange={(e) => setClipNameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleSaveClip();
                      }
                    }}
                    className="min-h-10 sm:max-w-xs"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!isReady || clipDuration < MIN_TRIM_DURATION_SECONDS}
                    onClick={handleSaveClip}
                    className="min-h-10 shrink-0"
                  >
                    <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                    <span>Simpan Klip</span>
                  </Button>
                </div>

                <div className="hidden lg:flex items-center gap-1.5 text-[11px] text-muted-foreground shrink-0">
                  <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
                  <kbd className="rounded-sm border border-border bg-muted px-1.5 py-0.5 font-mono text-foreground">I</kbd>
                  <span>Mulai</span>
                  <kbd className="rounded-sm border border-border bg-muted px-1.5 py-0.5 font-mono text-foreground">O</kbd>
                  <span>Akhir</span>
                  <kbd className="rounded-sm border border-border bg-muted px-1.5 py-0.5 font-mono text-foreground">J</kbd>
                  <span>/</span>
                  <kbd className="rounded-sm border border-border bg-muted px-1.5 py-0.5 font-mono text-foreground">L</kbd>
                  <span>±5d</span>
                  <kbd className="rounded-sm border border-border bg-muted px-1.5 py-0.5 font-mono text-foreground">K</kbd>
                  <span>Putar</span>
                </div>
              </div>

              {clips.length > 0 && (
                <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label="Daftar klip tersimpan">
                  {clips.map((clip) => {
                    const isCurrent =
                      Math.abs(clip.startTime - startTime) < 0.05 &&
                      Math.abs(clip.endTime - endTime) < 0.05;
                    return (
                      <li
                        key={clip.id}
                        className={cn(
                          "flex items-center gap-2 rounded-md border px-2.5 py-2",
                          isCurrent
                            ? "border-primary bg-accent-soft/60"
                            : "border-border bg-muted/35"
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => selectClip(clip.id)}
                          aria-pressed={isCurrent}
                          className="min-w-0 flex-1 text-left"
                          title={`Muat ${clip.name}`}
                        >
                          <span className="block text-[11px] font-mono tabular-nums text-accent-text font-semibold">
                            {formatTimeDisplay(clip.startTime)} - {formatTimeDisplay(clip.endTime)}
                          </span>
                        </button>
                        <Input
                          value={clip.name}
                          onChange={(e) => renameClip(clip.id, e.target.value)}
                          aria-label={`Nama klip ${clip.name}`}
                          className="min-h-8 h-8 w-28 px-2 text-xs bg-card"
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => removeClip(clip.id)}
                          aria-label={`Hapus klip ${clip.name}`}
                          className="min-h-8 min-w-8 h-8 w-8 shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {controlError && (
              <Alert variant="error">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{controlError}</span>
              </Alert>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
