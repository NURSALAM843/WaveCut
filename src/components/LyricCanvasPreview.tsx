"use client";

import * as React from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Film,
  Loader2,
} from "lucide-react";
import { useAudioStore } from "@/store/useAudioStore";
import {
  CANVAS_DIMENSIONS,
  CANVAS_THEMES,
  drawLyricCanvasFrame,
} from "@/lib/lyricCanvas";
import { computeExportLyrics, downloadBlob } from "@/lib/lyricExporter";
import { renderLyricVideoMp4 } from "@/lib/ffmpeg";
import { sanitizeFilename } from "@/lib/validation";
import type { CanvasAspectRatio, CanvasThemeId } from "@/types/audio";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

const ASPECT_OPTIONS: ReadonlyArray<{ id: CanvasAspectRatio; label: string; hint: string }> = [
  { id: "9:16", label: "9:16", hint: "Reels / Shorts" },
  { id: "1:1", label: "1:1", hint: "Feed" },
  { id: "16:9", label: "16:9", hint: "YouTube" },
];

export function LyricCanvasPreview() {
  const audioFile = useAudioStore((s) => s.audioFile);
  const audioExt = useAudioStore((s) => s.audioExt);
  const title = useAudioStore((s) => s.title);
  const currentTime = useAudioStore((s) => s.currentTime);
  const startTime = useAudioStore((s) => s.startTime);
  const endTime = useAudioStore((s) => s.endTime);
  const lyrics = useAudioStore((s) => s.lyrics);
  const autoAdjustToTrim = useAudioStore((s) => s.autoAdjustToTrim);
  const excludeOutsideTrim = useAudioStore((s) => s.excludeOutsideTrim);
  const audioEffects = useAudioStore((s) => s.audioEffects);

  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const [aspectRatio, setAspectRatio] = React.useState<CanvasAspectRatio>("9:16");
  const [theme, setTheme] = React.useState<CanvasThemeId>("studio-dark");
  const [isRendering, setIsRendering] = React.useState(false);
  const [renderProgress, setRenderProgress] = React.useState(0);
  const [renderStage, setRenderStage] = React.useState("");
  const [renderError, setRenderError] = React.useState<string | null>(null);
  const [renderSuccess, setRenderSuccess] = React.useState<string | null>(null);

  const speed = audioEffects.playbackSpeed > 0 ? audioEffects.playbackSpeed : 1;
  const clipDuration = Math.max(0.5, (endTime - startTime) / speed);

  const exportItems = React.useMemo(
    () =>
      computeExportLyrics({
        lyrics,
        startTime,
        endTime,
        autoAdjust: true,
        excludeOutsideTrim,
        playbackSpeed: speed,
        includeWordTimings: true,
      }),
    [lyrics, startTime, endTime, excludeOutsideTrim, speed]
  );

  const previewTime = React.useMemo(() => {
    const raw = autoAdjustToTrim ? Math.max(0, currentTime - startTime) : currentTime;
    return raw / speed;
  }, [autoAdjustToTrim, currentTime, startTime, speed]);

  const dims = CANVAS_DIMENSIONS[aspectRatio];

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    drawLyricCanvasFrame(ctx, {
      width: dims.width,
      height: dims.height,
      title: title || "WaveCut Clip",
      currentTime: previewTime,
      duration: clipDuration,
      items: exportItems,
      theme,
    });
  }, [dims.width, dims.height, title, previewTime, clipDuration, exportItems, theme]);

  const handleDownloadSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const name = `${sanitizeFilename(title || "lirik")}-${aspectRatio.replace(":", "x")}.png`;
      downloadBlob(blob, name);
      setRenderSuccess(`Snapshot ${name} telah diunduh.`);
    }, "image/png");
  };

  const handleRenderMp4 = async () => {
    if (!audioFile) {
      setRenderError("Muat berkas audio terlebih dahulu untuk merender video lirik.");
      return;
    }
    if (exportItems.length === 0) {
      setRenderError("Tambahkan minimal satu baris lirik bertimestamp dalam rentang trim.");
      return;
    }

    setRenderError(null);
    setRenderSuccess(null);
    setIsRendering(true);
    setRenderProgress(0);
    setRenderStage("Memulai render video...");

    try {
      const mp4Blob = await renderLyricVideoMp4({
        audioBlob: audioFile,
        audioExt,
        startTime,
        endTime,
        effects: audioEffects,
        items: exportItems,
        title: title || "WaveCut Clip",
        aspectRatio,
        theme,
        fps: 12,
        onProgress: (ratio) => setRenderProgress(Math.round(ratio * 100)),
        onStage: (stage) => setRenderStage(stage),
      });

      const filename = `${sanitizeFilename(title || "video-lirik")}-${aspectRatio.replace(":", "x")}.mp4`;
      downloadBlob(mp4Blob, filename);
      setRenderSuccess(`Video ${filename} siap diunduh.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Gagal merender video MP4.";
      setRenderError(message);
    } finally {
      setIsRendering(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-foreground">Rasio Layar</span>
          <div role="group" aria-label="Pilih rasio kanvas video" className="grid grid-cols-3 gap-1.5">
            {ASPECT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={aspectRatio === opt.id}
                disabled={isRendering}
                onClick={() => setAspectRatio(opt.id)}
                className={cn(
                  "flex min-h-11 flex-col items-center justify-center rounded-md border px-2 text-xs font-semibold transition-colors disabled:opacity-50",
                  aspectRatio === opt.id
                    ? "border-primary bg-accent-soft text-accent-text"
                    : "border-input bg-card text-foreground hover:bg-muted"
                )}
              >
                <span className="font-mono">{opt.label}</span>
                <span className="text-[10px] font-normal text-muted-foreground">{opt.hint}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-foreground">Tema Kanvas</span>
          <div role="group" aria-label="Pilih tema kanvas lirik" className="grid grid-cols-3 gap-1.5">
            {(Object.keys(CANVAS_THEMES) as CanvasThemeId[]).map((themeId) => (
              <button
                key={themeId}
                type="button"
                aria-pressed={theme === themeId}
                disabled={isRendering}
                onClick={() => setTheme(themeId)}
                className={cn(
                  "flex min-h-11 items-center justify-center rounded-md border px-2 text-xs font-medium text-center leading-tight transition-colors disabled:opacity-50",
                  theme === themeId
                    ? "border-primary bg-accent-soft text-accent-text"
                    : "border-input bg-card text-foreground hover:bg-muted"
                )}
              >
                {CANVAS_THEMES[themeId].label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="studio-deck flex items-center justify-center rounded-md border border-border bg-deck p-4">
        <canvas
          ref={canvasRef}
          width={dims.width}
          height={dims.height}
          aria-label={`Pratinjau kanvas lirik rasio ${aspectRatio}`}
          className={cn(
            "rounded-sm border border-border max-h-[380px] w-auto h-auto max-w-full"
          )}
        />
      </div>

      <p className="text-xs text-muted-foreground">
        Pratinjau mengikuti detik pemutaran secara langsung dengan sorotan karaoke per kata. Render .MP4 diproses di browser (maksimal 90 detik per klip, 12 fps H.264 + AAC).
      </p>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Button
          onClick={() => void handleRenderMp4()}
          disabled={isRendering || !audioFile || exportItems.length === 0}
        >
          {isRendering ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Merender ({renderProgress}%)</span>
            </>
          ) : (
            <>
              <Film className="h-4 w-4" aria-hidden="true" />
              <span>Render Video .MP4</span>
            </>
          )}
        </Button>

        <Button
          variant="outline"
          disabled={isRendering}
          onClick={handleDownloadSnapshot}
        >
          <Camera className="h-4 w-4" aria-hidden="true" />
          <span>Unduh Snapshot .PNG</span>
        </Button>
      </div>

      {isRendering && (
        <div className="space-y-1.5">
          <Progress value={renderProgress} label={renderStage || "Merender video MP4"} />
          <p className="text-xs text-muted-foreground">{renderStage}</p>
        </div>
      )}

      {renderError && (
        <Alert variant="error">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{renderError}</span>
        </Alert>
      )}

      {renderSuccess && !isRendering && (
        <Alert variant="success">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{renderSuccess}</span>
        </Alert>
      )}
    </div>
  );
}
