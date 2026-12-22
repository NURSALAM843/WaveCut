"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  FileAudio,
  Link2,
  Loader2,
  RefreshCw,
  Upload,
} from "lucide-react";
import { useAudioStore } from "@/store/useAudioStore";
import { clearProjectSnapshot } from "@/lib/projectStorage";
import { validateLocalAudioFile, validateYouTubeUrl } from "@/lib/validation";
import { formatFileSize, formatTimeDisplay } from "@/lib/time";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type InputMode = "local" | "youtube";

export function AudioInputPanel() {
  const sourceType = useAudioStore((s) => s.sourceType);
  const title = useAudioStore((s) => s.title);
  const audioFile = useAudioStore((s) => s.audioFile);
  const audioExt = useAudioStore((s) => s.audioExt);
  const duration = useAudioStore((s) => s.duration);
  const isLoadingAudio = useAudioStore((s) => s.isLoadingAudio);
  const audioError = useAudioStore((s) => s.audioError);

  const setAudioSource = useAudioStore((s) => s.setAudioSource);
  const clearAudio = useAudioStore((s) => s.clearAudio);
  const setLoadingAudio = useAudioStore((s) => s.setLoadingAudio);
  const setAudioError = useAudioStore((s) => s.setAudioError);

  const [mode, setMode] = React.useState<InputMode>("local");
  const [isDragging, setIsDragging] = React.useState(false);
  const [ytUrl, setYtUrl] = React.useState("");
  const [isExpanded, setIsExpanded] = React.useState(true);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const hasLoadedAudio = Boolean(sourceType && audioFile);

  const handleLocalFile = (file: File) => {
    const check = validateLocalAudioFile(file);
    if (!check.valid) {
      setAudioError(check.error);
      return;
    }

    setAudioSource({
      sourceType: "local",
      file,
      ext: check.ext,
      title: file.name,
    });
    setIsExpanded(false);
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) handleLocalFile(file);
    event.target.value = "";
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) handleLocalFile(file);
  };

  const handleYouTubeSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const check = validateYouTubeUrl(ytUrl);
    if (!check.valid) {
      setAudioError(check.error);
      return;
    }

    setAudioError(null);
    setLoadingAudio(true);

    try {
      const response = await fetch("/api/yt-audio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: check.normalizedUrl }),
      });

      if (!response.ok) {
        let message = `Gagal mengambil audio dari YouTube (status ${response.status}).`;
        try {
          const data = (await response.json()) as { error?: string };
          if (data.error) message = data.error;
        } catch {
          // keep default message
        }
        setAudioError(message);
        setLoadingAudio(false);
        return;
      }

      const blob = await response.blob();
      if (blob.size === 0) {
        setAudioError("Audio yang diterima dari server kosong.");
        setLoadingAudio(false);
        return;
      }

      const rawTitle = response.headers.get("X-Audio-Title");
      const decodedTitle = rawTitle ? decodeURIComponent(rawTitle) : "Audio YouTube";
      const headerDuration = Number(response.headers.get("X-Audio-Duration") ?? 0);
      const headerFormat = response.headers.get("X-Audio-Format") || "mp3";

      setAudioSource({
        sourceType: "youtube",
        file: blob,
        ext: headerFormat,
        title: decodedTitle,
        duration: Number.isFinite(headerDuration) ? headerDuration : 0,
      });
      setIsExpanded(false);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Koneksi terputus.";
      setAudioError(`Tidak dapat menghubungi endpoint server: ${reason}`);
      setLoadingAudio(false);
    }
  };

  const handleReplaceClick = () => {
    setAudioError(null);
    setIsExpanded(true);
  };

  const handleClearAudio = () => {
    clearAudio();
    void clearProjectSnapshot();
    setYtUrl("");
    setIsExpanded(true);
  };

  return (
    <Card className="border-border">
      <CardContent className="p-4 sm:p-5 space-y-3.5">
        {hasLoadedAudio && (
          <div className="flex flex-col gap-3 rounded-md border border-border bg-deck px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-border bg-card text-accent-text">
                <FileAudio className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{title}</p>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  <span>{sourceType === "youtube" ? "YouTube" : "Berkas Lokal"}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono uppercase">{audioExt}</span>
                  {audioFile && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatFileSize(audioFile.size)}</span>
                    </>
                  )}
                  {duration > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-accent-text">
                        {formatTimeDisplay(duration)}
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {isExpanded ? (
                <Button variant="ghost" size="sm" onClick={() => setIsExpanded(false)}>
                  Tutup panel
                </Button>
              ) : (
                <>
                  <Button variant="outline" size="sm" onClick={handleReplaceClick}>
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Ganti Audio</span>
                  </Button>
                  <Button variant="ghost" size="sm" onClick={handleClearAudio}>
                    Hapus
                  </Button>
                </>
              )}
            </div>
          </div>
        )}

        {(!hasLoadedAudio || isExpanded) && (
          <div className="space-y-3.5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="text-sm font-semibold text-foreground">Sumber Audio</h2>
              <div
                role="tablist"
                aria-label="Pilih metode input audio"
                className="grid grid-cols-2 gap-1 rounded-md border border-border bg-muted p-1"
              >
                <button
                  id="tab-local"
                  type="button"
                  role="tab"
                  aria-selected={mode === "local"}
                  aria-controls="panel-local"
                  onClick={() => {
                    setMode("local");
                    setAudioError(null);
                  }}
                  className={cn(
                    "flex min-h-10 items-center justify-center gap-1.5 rounded-sm px-3 text-xs sm:text-sm font-medium transition-colors",
                    mode === "local"
                      ? "bg-card text-foreground border border-border"
                      : "text-muted-foreground hover:text-foreground border border-transparent"
                  )}
                >
                  <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>File Lokal</span>
                </button>
                <button
                  id="tab-youtube"
                  type="button"
                  role="tab"
                  aria-selected={mode === "youtube"}
                  aria-controls="panel-youtube"
                  onClick={() => {
                    setMode("youtube");
                    setAudioError(null);
                  }}
                  className={cn(
                    "flex min-h-10 items-center justify-center gap-1.5 rounded-sm px-3 text-xs sm:text-sm font-medium transition-colors",
                    mode === "youtube"
                      ? "bg-card text-foreground border border-border"
                      : "text-muted-foreground hover:text-foreground border border-transparent"
                  )}
                >
                  <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>URL YouTube</span>
                </button>
              </div>
            </div>

            {mode === "local" ? (
              <div
                id="panel-local"
                role="tabpanel"
                aria-labelledby="tab-local"
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={cn(
                  "flex flex-col items-center justify-between gap-4 rounded-md border border-dashed px-4 py-6 text-center transition-colors sm:flex-row sm:text-left",
                  isDragging
                    ? "border-primary bg-accent-soft"
                    : "border-input bg-background"
                )}
              >
                <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center min-w-0">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-border bg-card text-accent-text">
                    <Upload className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <p className="text-sm font-semibold text-foreground">
                      Tarik dan lepas berkas audio di sini
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Format .MP3, .WAV, .M4A, .OGG (maks 50 MB). Diproses di browser tanpa unggah server.
                    </p>
                  </div>
                </div>
                <input
                  ref={fileInputRef}
                  id="local-audio-input"
                  type="file"
                  accept=".mp3,.wav,.m4a,.ogg,audio/mpeg,audio/wav,audio/mp4,audio/ogg,audio/x-m4a"
                  onChange={handleFileChange}
                  className="sr-only"
                />
                <Button
                  variant="default"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full sm:w-auto sm:shrink-0"
                >
                  Pilih File Audio
                </Button>
              </div>
            ) : (
              <form
                id="panel-youtube"
                role="tabpanel"
                aria-labelledby="tab-youtube"
                onSubmit={handleYouTubeSubmit}
                className="space-y-3 rounded-md border border-border bg-background p-4"
              >
                <div className="space-y-1.5">
                  <Label htmlFor="youtube-url-input">URL Video YouTube</Label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input
                      id="youtube-url-input"
                      type="url"
                      inputMode="url"
                      placeholder="https://www.youtube.com/watch?v=..."
                      value={ytUrl}
                      onChange={(e) => {
                        setYtUrl(e.target.value);
                        if (audioError) setAudioError(null);
                      }}
                      disabled={isLoadingAudio}
                      className="flex-1"
                    />
                    <Button
                      type="submit"
                      disabled={isLoadingAudio || ytUrl.trim().length === 0}
                      className="sm:shrink-0"
                    >
                      {isLoadingAudio ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          <span>Mengambil Audio...</span>
                        </>
                      ) : (
                        <span>Ambil Audio YouTube</span>
                      )}
                    </Button>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Mendukung youtube.com, music.youtube.com, dan youtu.be (maks 15 menit). Butuh pratinjau video dan pilihan MP3 320 kbps / WAV?{" "}
                  <Link
                    href="/youtube"
                    className="font-medium text-accent-text underline underline-offset-2 hover:opacity-85"
                  >
                    Buka menu Download YouTube
                  </Link>
                  .
                </p>
                {isLoadingAudio && (
                  <Alert variant="info">
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin mt-0.5" aria-hidden="true" />
                    <span>Mengambil metadata dan mengekstrak audio dari YouTube. Mohon tunggu sebentar.</span>
                  </Alert>
                )}
              </form>
            )}
          </div>
        )}

        {audioError && (
          <Alert variant="error">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{audioError}</span>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}
