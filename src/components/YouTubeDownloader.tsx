"use client";

import * as React from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  History,
  Link2,
  Loader2,
  Scissors,
  Search,
  Trash2,
  User,
} from "lucide-react";
import { useAudioStore, type YouTubeDownloadItem } from "@/store/useAudioStore";
import { downloadBlob } from "@/lib/lyricExporter";
import { formatFileSize, formatTimeDisplay, parseTimeInput } from "@/lib/time";
import { sanitizeFilename, validateYouTubeUrl } from "@/lib/validation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

interface YouTubeMetadata {
  videoId: string;
  normalizedUrl: string;
  title: string;
  author: string;
  duration: number;
  thumbnail: string;
  exceedsLimit: boolean;
  source: "yt-dlp" | "ytdl-core" | "oembed";
}

type FormatPresetId = "mp3-192" | "mp3-320" | "wav";

const FORMAT_PRESETS: ReadonlyArray<{
  id: FormatPresetId;
  format: "mp3" | "wav";
  bitrate: "192" | "320";
  label: string;
  spec: string;
  note: string;
}> = [
  {
    id: "mp3-192",
    format: "mp3",
    bitrate: "192",
    label: ".MP3",
    spec: "192 kbps",
    note: "Ukuran ringkas, cocok untuk musik harian dan kirim cepat.",
  },
  {
    id: "mp3-320",
    format: "mp3",
    bitrate: "320",
    label: ".MP3",
    spec: "320 kbps",
    note: "Kualitas MP3 tertinggi untuk arsip dan pemutaran jernih.",
  },
  {
    id: "wav",
    format: "wav",
    bitrate: "192",
    label: ".WAV",
    spec: "16-bit PCM",
    note: "Tanpa kompresi, cocok untuk editing ulang di DAW atau Remotion.",
  },
];

export function YouTubeDownloader() {
  const router = useRouter();
  const setAudioSource = useAudioStore((s) => s.setAudioSource);
  const youtubeHistory = useAudioStore((s) => s.youtubeHistory);
  const addYoutubeDownload = useAudioStore((s) => s.addYoutubeDownload);
  const removeYoutubeDownload = useAudioStore((s) => s.removeYoutubeDownload);
  const clearYoutubeHistory = useAudioStore((s) => s.clearYoutubeHistory);

  const [urlInput, setUrlInput] = React.useState("");
  const [presetId, setPresetId] = React.useState<FormatPresetId>("mp3-192");
  const [trimBeforeDownload, setTrimBeforeDownload] = React.useState(false);
  const [trimStartInput, setTrimStartInput] = React.useState("00:00");
  const [trimEndInput, setTrimEndInput] = React.useState("00:30");
  const [isCheckingInfo, setIsCheckingInfo] = React.useState(false);
  const [isExtracting, setIsExtracting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);
  const [meta, setMeta] = React.useState<YouTubeMetadata | null>(null);
  const [latestItem, setLatestItem] = React.useState<YouTubeDownloadItem | null>(null);

  const selectedPreset =
    FORMAT_PRESETS.find((item) => item.id === presetId) ?? FORMAT_PRESETS[0];

  const handleCheckInfo = async (event?: React.FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    const validation = validateYouTubeUrl(urlInput);
    if (!validation.valid) {
      setErrorMessage(validation.error);
      setMeta(null);
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);
    setIsCheckingInfo(true);

    try {
      const response = await fetch("/api/yt-info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: validation.normalizedUrl }),
      });

      const data = (await response.json()) as YouTubeMetadata & { error?: string };
      if (!response.ok) {
        setErrorMessage(data.error || `Gagal mengambil metadata video (status ${response.status}).`);
        setMeta(null);
        return;
      }

      setMeta(data);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Koneksi terputus.";
      setErrorMessage(`Tidak dapat menghubungi server: ${reason}`);
      setMeta(null);
    } finally {
      setIsCheckingInfo(false);
    }
  };

  const handleExtract = async (openInTrimmer: boolean) => {
    const validation = validateYouTubeUrl(urlInput);
    if (!validation.valid) {
      setErrorMessage(validation.error);
      return;
    }

    let trimPayload: { startTime?: number; endTime?: number } = {};
    if (trimBeforeDownload) {
      const s = parseTimeInput(trimStartInput);
      const e = parseTimeInput(trimEndInput);
      if (s === null || e === null || e <= s) {
        setErrorMessage(
          "Rentang Potong Langsung tidak valid. Pastikan waktu selesai lebih besar dari waktu mulai (contoh: 00:30)."
        );
        return;
      }
      trimPayload = { startTime: s, endTime: e };
    }

    setErrorMessage(null);
    setSuccessMessage(null);
    setIsExtracting(true);

    try {
      const response = await fetch("/api/yt-audio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: validation.normalizedUrl,
          format: selectedPreset.format,
          bitrate: selectedPreset.bitrate,
          ...trimPayload,
        }),
      });

      if (!response.ok) {
        let message = `Gagal mengekstrak audio dari YouTube (status ${response.status}).`;
        try {
          const data = (await response.json()) as { error?: string };
          if (data.error) message = data.error;
        } catch {
          // keep fallback message
        }
        setErrorMessage(message);
        return;
      }

      const blob = await response.blob();
      if (blob.size === 0) {
        setErrorMessage("Audio yang diterima dari server kosong.");
        return;
      }

      const rawTitle = response.headers.get("X-Audio-Title");
      const title =
        (rawTitle ? decodeURIComponent(rawTitle) : "") || meta?.title || "Audio YouTube";
      const headerDuration = Number(response.headers.get("X-Audio-Duration") ?? 0);
      const duration =
        Number.isFinite(headerDuration) && headerDuration > 0
          ? headerDuration
          : meta?.duration ?? 0;
      const headerExt = response.headers.get("X-Audio-Format") || selectedPreset.format;
      const finalFormat: "mp3" | "wav" = headerExt === "wav" ? "wav" : "mp3";

      const entry = addYoutubeDownload({
        videoId: validation.videoId,
        url: validation.normalizedUrl,
        title,
        author: meta?.author || "YouTube",
        format: finalFormat,
        bitrate: selectedPreset.bitrate,
        duration,
        size: blob.size,
        blob,
      });

      setLatestItem(entry);

      if (openInTrimmer) {
        setAudioSource({
          sourceType: "youtube",
          file: blob,
          ext: headerExt,
          title,
          duration,
        });
        router.push("/");
        return;
      }

      const filename = `${sanitizeFilename(title)}.${headerExt}`;
      downloadBlob(blob, filename);
      setSuccessMessage(
        `Audio "${title}" (${headerExt.toUpperCase()}, ${formatFileSize(blob.size)}) berhasil diunduh.`
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Koneksi terputus.";
      setErrorMessage(`Tidak dapat menghubungi server: ${reason}`);
    } finally {
      setIsExtracting(false);
    }
  };

  const handleDownloadSaved = (item: YouTubeDownloadItem) => {
    const filename = `${sanitizeFilename(item.title)}.${item.format}`;
    downloadBlob(item.blob, filename);
    setSuccessMessage(`Mengunduh ulang ${filename}.`);
  };

  const handleOpenInTrimmer = (item: YouTubeDownloadItem) => {
    setAudioSource({
      sourceType: "youtube",
      file: item.blob,
      ext: item.format,
      title: item.title,
      duration: item.duration,
    });
    router.push("/");
  };

  const isBusy = isCheckingInfo || isExtracting;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
      {/* Left 7 cols: Extractor Console */}
      <Card className="studio-chassis studio-faceplate border-border lg:col-span-7">
        <CardHeader className="pb-4">
          <CardTitle className="flex items-center gap-2 text-lg sm:text-xl">
            <Link2 className="h-5 w-5 shrink-0 text-accent-text" aria-hidden="true" />
            <span>Ekstraktor Audio YouTube</span>
          </CardTitle>
          <CardDescription>
            Tempel tautan video YouTube untuk melihat pratinjau metadata, memilih kualitas audio, mengunduh, atau langsung mengirim ke meja potong.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          <form onSubmit={(e) => void handleCheckInfo(e)} className="space-y-2.5">
            <Label htmlFor="yt-downloader-url">URL Video YouTube</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="yt-downloader-url"
                type="url"
                inputMode="url"
                placeholder="https://www.youtube.com/watch?v=..."
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                  if (meta) setMeta(null);
                }}
                disabled={isBusy}
                className="flex-1"
              />
              <Button
                type="submit"
                variant="secondary"
                disabled={isBusy || urlInput.trim().length === 0}
                className="sm:shrink-0"
              >
                {isCheckingInfo ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Memeriksa...</span>
                  </>
                ) : (
                  <>
                    <Search className="h-4 w-4" aria-hidden="true" />
                    <span>Cek Info</span>
                  </>
                )}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Mendukung youtube.com, music.youtube.com, youtu.be, dan Shorts (durasi maks 15 menit, ukuran maks 50 MB).
            </p>
          </form>

          {/* Metadata Preview */}
          {meta && (
            <div className="studio-deck flex flex-col gap-3.5 rounded-md border border-border bg-deck p-3.5 sm:flex-row sm:items-center">
              <div className="relative aspect-video w-full sm:w-44 shrink-0 overflow-hidden rounded-sm border border-border bg-card">
                <Image
                  src={meta.thumbnail}
                  alt={meta.title}
                  width={480}
                  height={270}
                  unoptimized
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-sm sm:text-base font-semibold text-foreground leading-snug line-clamp-2">
                  {meta.title}
                </p>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1 min-w-0 truncate">
                    <User className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{meta.author}</span>
                  </span>
                  {meta.duration > 0 && (
                    <span className="font-mono tabular-nums font-semibold text-accent-text">
                      {formatTimeDisplay(meta.duration)}
                    </span>
                  )}
                  <span className="rounded-sm border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                    via {meta.source}
                  </span>
                </p>
                {meta.exceedsLimit && (
                  <Alert variant="warning" className="mt-2 py-2 text-xs">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>Durasi video melebihi batas maksimum 15 menit.</span>
                  </Alert>
                )}
              </div>
            </div>
          )}

          {/* Format & Bitrate Selector */}
          <div className="space-y-2.5">
            <span className="block text-sm font-medium text-foreground">
              Format &amp; Kualitas Audio
            </span>
            <div
              role="group"
              aria-label="Pilih format dan kualitas audio YouTube"
              className="grid grid-cols-1 gap-2 sm:grid-cols-3"
            >
              {FORMAT_PRESETS.map((preset) => {
                const isSelected = preset.id === presetId;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={isSelected}
                    disabled={isExtracting}
                    onClick={() => setPresetId(preset.id)}
                    className={cn(
                      "flex min-h-16 flex-col items-start justify-center rounded-md border px-3.5 py-2.5 text-left transition-colors disabled:opacity-50",
                      isSelected
                        ? "border-primary bg-accent-soft text-accent-text"
                        : "border-input bg-background text-foreground hover:bg-muted"
                    )}
                  >
                    <span className="font-mono text-sm font-semibold">
                      {preset.label} · {preset.spec}
                    </span>
                    <span className="mt-0.5 text-[11px] font-normal text-muted-foreground leading-snug">
                      {preset.note}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Trim Before Download */}
          <div className="space-y-3 rounded-md border border-border bg-muted/35 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="space-y-0.5">
                <Label htmlFor="yt-trim-switch" className="text-sm font-medium">
                  Potong langsung sebelum diunduh (opsional)
                </Label>
                <p className="text-xs text-muted-foreground">
                  Hanya ekstrak bagian tertentu agar ukuran berkas lebih kecil dan lebih cepat.
                </p>
              </div>
              <Switch
                id="yt-trim-switch"
                checked={trimBeforeDownload}
                onCheckedChange={setTrimBeforeDownload}
                disabled={isExtracting}
              />
            </div>

            {trimBeforeDownload && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-1">
                <div className="space-y-1">
                  <Label htmlFor="yt-trim-start" className="text-xs">
                    Waktu Mulai (mm:ss / detik)
                  </Label>
                  <Input
                    id="yt-trim-start"
                    value={trimStartInput}
                    disabled={isExtracting}
                    onChange={(e) => setTrimStartInput(e.target.value)}
                    placeholder="00:00"
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="yt-trim-end" className="text-xs">
                    Waktu Selesai (mm:ss / detik)
                  </Label>
                  <Input
                    id="yt-trim-end"
                    value={trimEndInput}
                    disabled={isExtracting}
                    onChange={(e) => setTrimEndInput(e.target.value)}
                    placeholder="00:30"
                    className="font-mono tabular-nums"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Primary Actions */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <Button
              size="lg"
              disabled={
                isBusy ||
                urlInput.trim().length === 0 ||
                (!trimBeforeDownload && Boolean(meta?.exceedsLimit))
              }
              onClick={() => void handleExtract(false)}
            >
              {isExtracting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Mengekstrak Audio...</span>
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Ekstrak &amp; Unduh {selectedPreset.label}</span>
                </>
              )}
            </Button>

            <Button
              size="lg"
              variant="secondary"
              disabled={
                isBusy ||
                urlInput.trim().length === 0 ||
                (!trimBeforeDownload && Boolean(meta?.exceedsLimit))
              }
              onClick={() => void handleExtract(true)}
            >
              <Scissors className="h-4 w-4" aria-hidden="true" />
              <span>Ekstrak &amp; Potong Lagu</span>
            </Button>
          </div>

          {isExtracting && (
            <Alert variant="info">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin mt-0.5" aria-hidden="true" />
              <span>
                Mengunduh dan mengonversi audio ke {selectedPreset.label} ({selectedPreset.spec}). Mohon tunggu sampai proses selesai.
              </span>
            </Alert>
          )}

          {errorMessage && (
            <Alert variant="error">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMessage}</span>
            </Alert>
          )}

          {successMessage && !isExtracting && (
            <Alert variant="success">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{successMessage}</span>
            </Alert>
          )}

          {/* Built-in Audio Preview Deck for Latest Extracted Track */}
          {latestItem && (
            <div className="studio-deck space-y-3 rounded-md border border-border bg-deck p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <span className="block text-[10px] font-semibold tracking-wider text-muted-foreground">
                    SIAP DIPUTAR
                  </span>
                  <p className="truncate text-sm font-semibold text-foreground">
                    {latestItem.title}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-xs tabular-nums text-accent-text">
                  {latestItem.format.toUpperCase()} · {formatFileSize(latestItem.size)}
                </span>
              </div>

              <audio
                controls
                src={latestItem.objectUrl}
                aria-label={`Pratinjau audio ${latestItem.title}`}
                className="w-full h-10"
              />

              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => handleDownloadSaved(latestItem)}>
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Unduh Lagi</span>
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => handleOpenInTrimmer(latestItem)}
                >
                  <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Buka di Potong Lagu</span>
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Right 5 cols: Session History & Server Notes */}
      <div className="space-y-6 lg:col-span-5">
        <Card className="border-border">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
                <History className="h-5 w-5 shrink-0 text-accent-text" aria-hidden="true" />
                <span>Riwayat Sesi ({youtubeHistory.length})</span>
              </CardTitle>
              {youtubeHistory.length > 0 && (
                <Button variant="ghost" size="sm" onClick={clearYoutubeHistory}>
                  Bersihkan
                </Button>
              )}
            </div>
            <CardDescription>
              Berkas yang sudah diekstrak pada tab browser ini. Dapat diunduh ulang atau langsung dikirim ke Potong Lagu.
            </CardDescription>
          </CardHeader>

          <CardContent>
            {youtubeHistory.length === 0 ? (
              <div className="rounded-md border border-border bg-muted/40 px-4 py-8 text-center text-xs text-muted-foreground leading-relaxed">
                Belum ada audio YouTube yang diekstrak pada sesi ini. Tempel tautan di panel sebelah kiri lalu tekan Ekstrak &amp; Unduh.
              </div>
            ) : (
              <ul className="space-y-2.5 max-h-96 overflow-y-auto pr-1" aria-label="Riwayat audio YouTube">
                {youtubeHistory.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-col gap-2.5 rounded-md border border-border bg-background p-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="truncate text-sm font-semibold text-foreground">{item.title}</p>
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                        <span className="text-accent-text font-semibold uppercase">
                          {item.format}
                          {item.format === "mp3" ? ` ${item.bitrate}` : " PCM"}
                        </span>
                        <span>{formatFileSize(item.size)}</span>
                        {item.duration > 0 && <span>{formatTimeDisplay(item.duration)}</span>}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleDownloadSaved(item)}
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Unduh</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => handleOpenInTrimmer(item)}
                      >
                        <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Potong</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          if (latestItem?.id === item.id) setLatestItem(null);
                          removeYoutubeDownload(item.id);
                        }}
                        aria-label={`Hapus ${item.title} dari riwayat`}
                        className="ml-auto px-2.5"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="border-border">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Catatan Kompatibilitas YouTube</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs text-muted-foreground leading-relaxed">
            <p>
              Backend memeriksa binary <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-foreground">yt-dlp</code> terlebih dahulu karena paling tahan terhadap perubahan YouTube. Jika belum tersedia, server mencoba fallback <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-foreground">@distube/ytdl-core</code>.
            </p>
            <p>
              Untuk memasang di macOS agar ekstraksi selalu lancar, jalankan{" "}
              <code className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-foreground">
                brew install yt-dlp
              </code>
              .
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
