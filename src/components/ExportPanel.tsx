"use client";

import * as React from "react";
import JSZip from "jszip";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileArchive,
  FileText,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { useAudioStore } from "@/store/useAudioStore";
import { hasActiveAudioEffects, trimAudio } from "@/lib/ffmpeg";
import {
  computeExportLyrics,
  downloadBlob,
  downloadTextFile,
  exportToAss,
  exportToJson,
  exportToLrc,
  exportToSrt,
  exportToVtt,
} from "@/lib/lyricExporter";
import { formatTimeDisplay } from "@/lib/time";
import { MIN_TRIM_DURATION_SECONDS, sanitizeFilename } from "@/lib/validation";
import type { AudioExportFormat, LyricExportFormat, SyncedLyricItem } from "@/types/audio";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

const FADE_OPTIONS = [0, 0.5, 1, 2, 3] as const;
const SPEED_PRESETS = [0.85, 1.0, 1.15, 1.25] as const;

function buildLyricOutput(
  format: LyricExportFormat,
  items: SyncedLyricItem[],
  title: string,
  clipDuration: number,
  includeWordTimings: boolean
): string {
  if (items.length === 0) return "";
  if (format === "lrc") return exportToLrc(items, title, includeWordTimings);
  if (format === "srt") return exportToSrt(items, clipDuration);
  if (format === "vtt") return exportToVtt(items, clipDuration);
  if (format === "ass") return exportToAss(items, clipDuration, title);
  return exportToJson(items, includeWordTimings);
}

export function ExportPanel() {
  const audioFile = useAudioStore((s) => s.audioFile);
  const audioExt = useAudioStore((s) => s.audioExt);
  const title = useAudioStore((s) => s.title);
  const startTime = useAudioStore((s) => s.startTime);
  const endTime = useAudioStore((s) => s.endTime);

  const audioEffects = useAudioStore((s) => s.audioEffects);
  const setAudioEffects = useAudioStore((s) => s.setAudioEffects);
  const resetAudioEffects = useAudioStore((s) => s.resetAudioEffects);
  const clips = useAudioStore((s) => s.clips);

  const includeLyrics = useAudioStore((s) => s.includeLyrics);
  const autoAdjustToTrim = useAudioStore((s) => s.autoAdjustToTrim);
  const excludeOutsideTrim = useAudioStore((s) => s.excludeOutsideTrim);
  const includeWordTimings = useAudioStore((s) => s.includeWordTimings);
  const setIncludeWordTimings = useAudioStore((s) => s.setIncludeWordTimings);
  const lyrics = useAudioStore((s) => s.lyrics);

  const isExporting = useAudioStore((s) => s.isExporting);
  const exportProgress = useAudioStore((s) => s.exportProgress);
  const exportStage = useAudioStore((s) => s.exportStage);
  const exportError = useAudioStore((s) => s.exportError);
  const setExportState = useAudioStore((s) => s.setExportState);

  const [audioFormat, setAudioFormat] = React.useState<AudioExportFormat>("mp3");
  const [lyricFormat, setLyricFormat] = React.useState<LyricExportFormat>("json");
  const [audioSuccess, setAudioSuccess] = React.useState<string | null>(null);
  const [lyricFeedback, setLyricFeedback] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const safeSpeed = audioEffects.playbackSpeed > 0 ? audioEffects.playbackSpeed : 1;
  const rawClipDuration = Math.max(0, endTime - startTime);
  const outputClipDuration = rawClipDuration / safeSpeed;
  const canTrimAudio = Boolean(
    audioFile && rawClipDuration >= MIN_TRIM_DURATION_SECONDS && !isExporting
  );
  const effectsActive = hasActiveAudioEffects(audioEffects);

  const computedLyrics = React.useMemo(
    () =>
      computeExportLyrics({
        lyrics,
        startTime,
        endTime,
        autoAdjust: autoAdjustToTrim,
        excludeOutsideTrim,
        playbackSpeed: safeSpeed,
        includeWordTimings,
      }),
    [lyrics, startTime, endTime, autoAdjustToTrim, excludeOutsideTrim, safeSpeed, includeWordTimings]
  );

  const lyricPreview = React.useMemo(
    () => buildLyricOutput(lyricFormat, computedLyrics, title, outputClipDuration, includeWordTimings),
    [lyricFormat, computedLyrics, title, outputClipDuration, includeWordTimings]
  );

  const handleDownloadAudio = async () => {
    if (!audioFile) return;

    setAudioSuccess(null);
    setExportState({
      isExporting: true,
      exportProgress: 0,
      exportStage: "Memulai proses pemotongan...",
      exportError: null,
    });

    try {
      const outputBlob = await trimAudio({
        file: audioFile,
        inputExt: audioExt,
        startTime,
        endTime,
        outputFormat: audioFormat,
        effects: audioEffects,
        onProgress: (ratio) => {
          setExportState({ exportProgress: Math.round(ratio * 100) });
        },
        onStage: (stage) => {
          setExportState({ exportStage: stage });
        },
      });

      const baseName = sanitizeFilename(title || "audio");
      const filename = `${baseName}-trim.${audioFormat}`;
      downloadBlob(outputBlob, filename);

      setAudioSuccess(`Berkas ${filename} (${formatTimeDisplay(outputClipDuration)}) siap diunduh.`);
      setExportState({
        isExporting: false,
        exportProgress: 100,
        exportStage: "Selesai",
        exportError: null,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Terjadi kesalahan saat memotong audio.";
      setExportState({
        isExporting: false,
        exportProgress: 0,
        exportStage: "",
        exportError: message,
      });
    }
  };

  const handleDownloadZipBundle = async () => {
    if (!audioFile) return;
    setAudioSuccess(null);
    setExportState({
      isExporting: true,
      exportProgress: 0,
      exportStage: "Menyiapkan bundel ZIP...",
      exportError: null,
    });

    try {
      const audioBlob = await trimAudio({
        file: audioFile,
        inputExt: audioExt,
        startTime,
        endTime,
        outputFormat: audioFormat,
        effects: audioEffects,
        onProgress: (ratio) => setExportState({ exportProgress: Math.round(ratio * 80) }),
        onStage: (stage) => setExportState({ exportStage: stage }),
      });

      const zip = new JSZip();
      const baseName = sanitizeFilename(title || "audio");
      zip.file(`${baseName}-trim.${audioFormat}`, audioBlob);

      if (includeLyrics && computedLyrics.length > 0) {
        zip.file(`${baseName}.${lyricFormat}`, lyricPreview);
      }

      setExportState({ exportStage: "Mengompres arsip ZIP...", exportProgress: 90 });
      const zipBlob = await zip.generateAsync({ type: "blob" });
      const zipName = `${baseName}-bundle.zip`;
      downloadBlob(zipBlob, zipName);

      setAudioSuccess(`Bundel ${zipName} berhasil diunduh.`);
      setExportState({
        isExporting: false,
        exportProgress: 100,
        exportStage: "Selesai",
        exportError: null,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Gagal membuat arsip ZIP.";
      setExportState({ isExporting: false, exportProgress: 0, exportStage: "", exportError: message });
    }
  };

  const handleBatchExportClipsZip = async () => {
    if (!audioFile || clips.length === 0) return;
    setAudioSuccess(null);
    setExportState({
      isExporting: true,
      exportProgress: 0,
      exportStage: `Memproses ${clips.length} klip...`,
      exportError: null,
    });

    try {
      const zip = new JSZip();
      const baseName = sanitizeFilename(title || "audio");

      for (let i = 0; i < clips.length; i++) {
        const clip = clips[i];
        const safeClipName = sanitizeFilename(clip.name || `klip-${i + 1}`);
        const prefix = `${String(i + 1).padStart(2, "0")}-${safeClipName}`;

        setExportState({
          exportStage: `Memotong klip ${i + 1}/${clips.length}: ${clip.name}`,
          exportProgress: Math.round((i / clips.length) * 85),
        });

        const clipBlob = await trimAudio({
          file: audioFile,
          inputExt: audioExt,
          startTime: clip.startTime,
          endTime: clip.endTime,
          outputFormat: audioFormat,
          effects: audioEffects,
        });

        zip.file(`${prefix}.${audioFormat}`, clipBlob);

        if (includeLyrics) {
          const clipItems = computeExportLyrics({
            lyrics,
            startTime: clip.startTime,
            endTime: clip.endTime,
            autoAdjust: true,
            excludeOutsideTrim: true,
            playbackSpeed: safeSpeed,
            includeWordTimings,
          });
          if (clipItems.length > 0) {
            const clipDur = Math.max(0, clip.endTime - clip.startTime) / safeSpeed;
            zip.file(
              `${prefix}.${lyricFormat}`,
              buildLyricOutput(lyricFormat, clipItems, `${title} - ${clip.name}`, clipDur, includeWordTimings)
            );
          }
        }
      }

      setExportState({ exportStage: "Mengompres arsip multi-klip...", exportProgress: 92 });
      const zipBlob = await zip.generateAsync({ type: "blob" });
      const zipName = `${baseName}-${clips.length}-klip.zip`;
      downloadBlob(zipBlob, zipName);

      setAudioSuccess(`${clips.length} klip berhasil dikemas ke ${zipName}.`);
      setExportState({
        isExporting: false,
        exportProgress: 100,
        exportStage: "Selesai",
        exportError: null,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Gagal mengekspor multi-klip.";
      setExportState({ isExporting: false, exportProgress: 0, exportStage: "", exportError: message });
    }
  };

  const handleDownloadLyrics = () => {
    if (computedLyrics.length === 0) {
      setLyricFeedback("Belum ada baris lirik yang memiliki timestamp pada rentang ini.");
      return;
    }

    const baseName = sanitizeFilename(title || "lirik");
    const filename = `${baseName}.${lyricFormat}`;
    const mimeType =
      lyricFormat === "json"
        ? "application/json;charset=utf-8"
        : "text/plain;charset=utf-8";

    downloadTextFile(lyricPreview, filename, mimeType);
    setLyricFeedback(`Berkas ${filename} (${computedLyrics.length} baris) telah diunduh.`);
  };

  const handleCopyLyrics = async () => {
    if (!lyricPreview) return;
    try {
      await navigator.clipboard.writeText(lyricPreview);
      setCopied(true);
      setLyricFeedback(`Isi format .${lyricFormat.toUpperCase()} disalin ke clipboard.`);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setLyricFeedback("Gagal menyalin otomatis. Pilih teks pratinjau lalu salin manual.");
    }
  };

  return (
    <Card className="studio-chassis flex flex-col border-border lg:sticky lg:top-20">
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center gap-2">
          <Download className="h-5 w-5 shrink-0 text-accent-text" aria-hidden="true" />
          <span>Ekspor &amp; Efek Audio</span>
        </CardTitle>
        <CardDescription>
          Pemotongan, efek audio, dan arsip ZIP dijalankan di browser lewat FFmpeg WASM.
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-5">
        {/* Audio Effects Accordion (native details for accessibility) */}
        <details className="rounded-md border border-border bg-muted/35 p-3.5" open={effectsActive}>
          <summary className="flex items-center justify-between gap-2 text-sm font-semibold text-foreground select-none">
            <span className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-accent-text" aria-hidden="true" />
              <span>Efek Audio</span>
            </span>
            <span className="text-[11px] font-mono text-muted-foreground">
              {effectsActive ? "Aktif" : "Default"}
            </span>
          </summary>

          <div className="mt-4 space-y-4">
            {/* Fade In / Out */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-foreground">
                  Fade In: <span className="font-mono text-accent-text">{audioEffects.fadeInSec}d</span>
                </span>
                <div className="flex flex-wrap gap-1">
                  {FADE_OPTIONS.map((sec) => (
                    <button
                      key={`in-${sec}`}
                      type="button"
                      aria-pressed={audioEffects.fadeInSec === sec}
                      onClick={() => setAudioEffects({ fadeInSec: sec })}
                      className={cn(
                        "min-h-8 rounded-sm border px-2 font-mono text-[11px] font-semibold transition-colors",
                        audioEffects.fadeInSec === sec
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-card text-foreground hover:bg-muted"
                      )}
                    >
                      {sec === 0 ? "Off" : `${sec}d`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-foreground">
                  Fade Out: <span className="font-mono text-accent-text">{audioEffects.fadeOutSec}d</span>
                </span>
                <div className="flex flex-wrap gap-1">
                  {FADE_OPTIONS.map((sec) => (
                    <button
                      key={`out-${sec}`}
                      type="button"
                      aria-pressed={audioEffects.fadeOutSec === sec}
                      onClick={() => setAudioEffects({ fadeOutSec: sec })}
                      className={cn(
                        "min-h-8 rounded-sm border px-2 font-mono text-[11px] font-semibold transition-colors",
                        audioEffects.fadeOutSec === sec
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-card text-foreground hover:bg-muted"
                      )}
                    >
                      {sec === 0 ? "Off" : `${sec}d`}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Loudness Normalization & Gain */}
            <div className="space-y-2.5 border-t border-border/70 pt-3">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="normalize-loudness-switch" className="text-xs font-medium">
                  Normalisasi volume (-14 LUFS)
                </Label>
                <Switch
                  id="normalize-loudness-switch"
                  checked={audioEffects.normalizeLoudness}
                  onCheckedChange={(checked) => setAudioEffects({ normalizeLoudness: checked })}
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="gain-slider" className="font-medium">Gain volume</Label>
                  <span className="font-mono tabular-nums text-accent-text font-semibold">
                    {audioEffects.gainDb > 0 ? `+${audioEffects.gainDb}` : audioEffects.gainDb} dB
                  </span>
                </div>
                <input
                  id="gain-slider"
                  type="range"
                  min={-12}
                  max={12}
                  step={1}
                  value={audioEffects.gainDb}
                  onChange={(e) => setAudioEffects({ gainDb: Number(e.target.value) })}
                  className="w-full accent-[var(--primary)]"
                />
              </div>
            </div>

            {/* Speed & Pitch */}
            <div className="space-y-2.5 border-t border-border/70 pt-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="speed-slider" className="font-medium">Kecepatan (tempo)</Label>
                  <span className="font-mono tabular-nums text-accent-text font-semibold">
                    {audioEffects.playbackSpeed.toFixed(2)}x
                  </span>
                </div>
                <input
                  id="speed-slider"
                  type="range"
                  min={0.75}
                  max={1.5}
                  step={0.05}
                  value={audioEffects.playbackSpeed}
                  onChange={(e) => setAudioEffects({ playbackSpeed: Number(e.target.value) })}
                  className="w-full accent-[var(--primary)]"
                />
                <div className="flex flex-wrap gap-1">
                  {SPEED_PRESETS.map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      aria-pressed={Math.abs(audioEffects.playbackSpeed - spd) < 0.01}
                      onClick={() => setAudioEffects({ playbackSpeed: spd })}
                      className={cn(
                        "min-h-8 rounded-sm border px-2 font-mono text-[11px] font-semibold transition-colors",
                        Math.abs(audioEffects.playbackSpeed - spd) < 0.01
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-card text-foreground hover:bg-muted"
                      )}
                    >
                      {spd === 0.85 ? "0.85x Slow" : spd === 1.15 ? "1.15x Fast" : `${spd.toFixed(2)}x`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="pitch-slider" className="font-medium">Nada (pitch)</Label>
                  <span className="font-mono tabular-nums text-accent-text font-semibold">
                    {audioEffects.pitchSemitones > 0
                      ? `+${audioEffects.pitchSemitones}`
                      : audioEffects.pitchSemitones}{" "}
                    st
                  </span>
                </div>
                <input
                  id="pitch-slider"
                  type="range"
                  min={-6}
                  max={6}
                  step={1}
                  value={audioEffects.pitchSemitones}
                  onChange={(e) => setAudioEffects({ pitchSemitones: Number(e.target.value) })}
                  className="w-full accent-[var(--primary)]"
                />
              </div>

              {effectsActive && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={resetAudioEffects}
                  className="w-full min-h-9"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset Semua Efek Audio</span>
                </Button>
              )}
            </div>
          </div>
        </details>

        {/* Audio Export Section */}
        <section className="space-y-3.5" aria-labelledby="export-audio-heading">
          <div className="space-y-2">
            <h3 id="export-audio-heading" className="text-sm font-semibold text-foreground">
              Audio Hasil Potongan
            </h3>
            <div className="studio-deck flex items-center justify-between gap-2 rounded-md border border-border bg-deck px-3 py-2.5 font-mono text-xs tabular-nums">
              <span className="text-muted-foreground">
                {audioFile
                  ? `${formatTimeDisplay(startTime)} - ${formatTimeDisplay(endTime)}`
                  : "00:00.00 - 00:00.00"}
              </span>
              <span
                className={cn(
                  "font-semibold",
                  audioFile ? "text-accent-text" : "text-muted-foreground"
                )}
              >
                {formatTimeDisplay(outputClipDuration)}
              </span>
            </div>
          </div>

          <div
            role="group"
            aria-label="Pilih format output audio"
            className="grid grid-cols-2 gap-2"
          >
            {(
              [
                { id: "mp3", spec: "192 kbps VBR" },
                { id: "wav", spec: "16-bit PCM" },
              ] as const
            ).map((fmt) => (
              <button
                key={fmt.id}
                type="button"
                aria-pressed={audioFormat === fmt.id}
                onClick={() => setAudioFormat(fmt.id)}
                className={cn(
                  "flex min-h-12 flex-col items-center justify-center rounded-md border px-3 py-2 text-sm font-semibold transition-colors",
                  audioFormat === fmt.id
                    ? "border-primary bg-accent-soft text-accent-text"
                    : "border-input bg-background text-foreground hover:bg-muted"
                )}
              >
                <span className="font-mono">.{fmt.id.toUpperCase()}</span>
                <span className="text-[11px] font-normal text-muted-foreground">{fmt.spec}</span>
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <Button
              onClick={() => void handleDownloadAudio()}
              disabled={!canTrimAudio}
              size="lg"
              className="w-full"
            >
              {isExporting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Memproses ({exportProgress}%)</span>
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Potong &amp; Unduh .{audioFormat.toUpperCase()}</span>
                </>
              )}
            </Button>

            <Button
              variant="secondary"
              disabled={!canTrimAudio}
              onClick={() => void handleDownloadZipBundle()}
              className="w-full"
            >
              <FileArchive className="h-4 w-4" aria-hidden="true" />
              <span>Bundel .ZIP (Audio{includeLyrics && computedLyrics.length > 0 ? " + Lirik" : ""})</span>
            </Button>

            {clips.length > 0 && (
              <Button
                variant="outline"
                disabled={!audioFile || isExporting}
                onClick={() => void handleBatchExportClipsZip()}
                className="w-full"
              >
                <FileArchive className="h-4 w-4" aria-hidden="true" />
                <span>Ekspor Semua Klip ({clips.length}) .ZIP</span>
              </Button>
            )}
          </div>

          {isExporting && (
            <div className="space-y-1.5">
              <Progress value={exportProgress} label={exportStage || "Memotong audio"} />
              <p className="text-xs text-muted-foreground">{exportStage}</p>
            </div>
          )}

          {exportError && (
            <Alert variant="error">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{exportError}</span>
            </Alert>
          )}

          {audioSuccess && !isExporting && (
            <Alert variant="success">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{audioSuccess}</span>
            </Alert>
          )}
        </section>

        {/* Lyric Export Section */}
        <section
          className="space-y-4 border-t border-border pt-5"
          aria-labelledby="export-lyrics-heading"
        >
          <div className="space-y-1">
            <h3
              id="export-lyrics-heading"
              className="flex items-center gap-2 text-sm font-semibold text-foreground"
            >
              <FileText className="h-4 w-4 text-accent-text" aria-hidden="true" />
              <span>Berkas Lirik</span>
            </h3>
            <p className="text-xs text-muted-foreground">
              {includeLyrics
                ? `${computedLyrics.length} baris siap diekspor${autoAdjustToTrim ? " (offset ke 00:00)" : " (waktu asli)"}${Math.abs(safeSpeed - 1) >= 0.01 ? ` · tempo ${safeSpeed.toFixed(2)}x` : ""}.`
                : "Aktifkan sakelar Sertakan Lirik untuk mengunduh berkas lirik."}
            </p>
          </div>

          {includeLyrics && (
            <>
              <div
                role="group"
                aria-label="Pilih format output lirik"
                className="grid grid-cols-3 gap-1.5 sm:grid-cols-5"
              >
                {(
                  [
                    { id: "lrc", label: ".LRC" },
                    { id: "srt", label: ".SRT" },
                    { id: "vtt", label: ".VTT" },
                    { id: "ass", label: ".ASS" },
                    { id: "json", label: ".JSON" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={lyricFormat === item.id}
                    onClick={() => {
                      setLyricFormat(item.id);
                      setLyricFeedback(null);
                      setCopied(false);
                    }}
                    className={cn(
                      "flex min-h-10 items-center justify-center rounded-md border px-2 font-mono text-xs font-semibold transition-colors",
                      lyricFormat === item.id
                        ? "border-primary bg-accent-soft text-accent-text"
                        : "border-input bg-background text-foreground hover:bg-muted"
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/35 px-3 py-2">
                <Label htmlFor="word-timings-switch" className="text-xs font-normal">
                  Sertakan waktu per kata (karaoke / Remotion)
                </Label>
                <Switch
                  id="word-timings-switch"
                  checked={includeWordTimings}
                  onCheckedChange={setIncludeWordTimings}
                />
              </div>

              {computedLyrics.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-muted-foreground">
                    Pratinjau ({lyricFormat.toUpperCase()}):
                  </p>
                  <pre className="studio-deck max-h-48 overflow-auto rounded-md border border-border bg-deck p-3 font-mono text-xs leading-relaxed text-foreground">
                    {lyricPreview}
                  </pre>
                </div>
              ) : (
                <div className="rounded-md border border-border bg-muted/50 px-3.5 py-4 text-xs text-muted-foreground">
                  Belum ada baris lirik bertimestamp dalam rentang ekspor. Catat atau sinkronkan lirik terlebih dahulu.
                </div>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Button
                  variant="secondary"
                  onClick={handleDownloadLyrics}
                  disabled={computedLyrics.length === 0}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Unduh .{lyricFormat.toUpperCase()}</span>
                </Button>
                <Button
                  variant="outline"
                  onClick={() => void handleCopyLyrics()}
                  disabled={computedLyrics.length === 0}
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4" aria-hidden="true" />
                      <span>Tersalin</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      <span>Salin</span>
                    </>
                  )}
                </Button>
              </div>

              {lyricFeedback && (
                <Alert variant={computedLyrics.length > 0 ? "success" : "warning"}>
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{lyricFeedback}</span>
                </Alert>
              )}
            </>
          )}
        </section>
      </CardContent>
    </Card>
  );
}
