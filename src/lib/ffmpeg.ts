import type { FFmpeg } from "@ffmpeg/ffmpeg";
import type {
  AudioEffects,
  AudioExportFormat,
  CanvasAspectRatio,
  CanvasThemeId,
  SyncedLyricItem,
} from "@/types/audio";
import { MIN_TRIM_DURATION_SECONDS } from "@/lib/validation";
import { CANVAS_DIMENSIONS, drawLyricCanvasFrame } from "@/lib/lyricCanvas";

let ffmpegInstance: FFmpeg | null = null;
let loadPromise: Promise<FFmpeg> | null = null;

export interface TrimAudioParams {
  file: File | Blob;
  inputExt: string;
  startTime: number;
  endTime: number;
  outputFormat: AudioExportFormat;
  effects?: AudioEffects;
  onProgress?: (ratio: number) => void;
  onStage?: (stage: string) => void;
}

export function hasActiveAudioEffects(effects?: AudioEffects): boolean {
  if (!effects) return false;
  return (
    effects.fadeInSec > 0 ||
    effects.fadeOutSec > 0 ||
    effects.normalizeLoudness ||
    Math.abs(effects.gainDb) >= 0.1 ||
    Math.abs(effects.playbackSpeed - 1) >= 0.01 ||
    effects.pitchSemitones !== 0
  );
}

/**
 * Builds FFmpeg -af filter array from WaveCut audio effects.
 * Handles pitch shifting via asetrate/aresample while preserving requested
 * playback speed through chained atempo filters (each clamped to 0.5..2.0).
 */
export function buildAudioFilterChain(
  effects: AudioEffects | undefined,
  clipDuration: number
): string[] {
  if (!effects) return [];
  const filters: string[] = [];

  const speed = Math.min(Math.max(effects.playbackSpeed || 1, 0.5), 2.0);
  const pitchFactor = Math.pow(2, (effects.pitchSemitones || 0) / 12);

  if (effects.pitchSemitones !== 0) {
    const newRate = Math.round(44100 * pitchFactor);
    filters.push(`asetrate=${newRate}`);
    filters.push("aresample=44100");
  }

  let requiredTempo = speed / pitchFactor;
  while (requiredTempo < 0.5) {
    filters.push("atempo=0.5");
    requiredTempo /= 0.5;
  }
  while (requiredTempo > 2.0) {
    filters.push("atempo=2.0");
    requiredTempo /= 2.0;
  }
  if (Math.abs(requiredTempo - 1) >= 0.005) {
    filters.push(`atempo=${requiredTempo.toFixed(4)}`);
  }

  if (Math.abs(effects.gainDb) >= 0.1) {
    filters.push(`volume=${effects.gainDb.toFixed(1)}dB`);
  }

  if (effects.normalizeLoudness) {
    filters.push("loudnorm=I=-14:TP=-1.5:LRA=11");
  }

  const outputDuration = Math.max(0.2, clipDuration / speed);
  if (effects.fadeInSec > 0) {
    const fadeIn = Math.min(effects.fadeInSec, outputDuration / 2);
    filters.push(`afade=t=in:st=0:d=${fadeIn.toFixed(3)}`);
  }
  if (effects.fadeOutSec > 0) {
    const fadeOut = Math.min(effects.fadeOutSec, outputDuration / 2);
    const fadeStart = Math.max(0, outputDuration - fadeOut);
    filters.push(`afade=t=out:st=${fadeStart.toFixed(3)}:d=${fadeOut.toFixed(3)}`);
  }

  return filters;
}

export async function loadFFmpeg(onStage?: (stage: string) => void): Promise<FFmpeg> {
  if (typeof window === "undefined") {
    throw new Error("Pemrosesan FFmpeg hanya dapat dijalankan di browser.");
  }

  if (ffmpegInstance && ffmpegInstance.loaded) {
    return ffmpegInstance;
  }

  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = (async () => {
    onStage?.("Memuat mesin FFmpeg...");
    const [{ FFmpeg: FFmpegClass }, { toBlobURL }] = await Promise.all([
      import("@ffmpeg/ffmpeg"),
      import("@ffmpeg/util"),
    ]);

    const ffmpeg = new FFmpegClass();
    const baseURL = `${window.location.origin}/ffmpeg`;

    try {
      const coreURL = await toBlobURL(`${baseURL}/ffmpeg-core.js`, "text/javascript");
      const wasmURL = await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, "application/wasm");
      await ffmpeg.load({ coreURL, wasmURL });
    } catch (error) {
      loadPromise = null;
      const reason = error instanceof Error ? error.message : "Gagal memuat berkas WASM.";
      throw new Error(
        `Tidak dapat memuat mesin FFmpeg WebAssembly (${reason}). Pastikan browser mendukung WebAssembly dan header COOP/COEP aktif.`
      );
    }

    ffmpegInstance = ffmpeg;
    return ffmpeg;
  })();

  return loadPromise;
}

export async function trimAudio({
  file,
  inputExt,
  startTime,
  endTime,
  outputFormat,
  effects,
  onProgress,
  onStage,
}: TrimAudioParams): Promise<Blob> {
  if (!Number.isFinite(startTime) || !Number.isFinite(endTime)) {
    throw new Error("Nilai waktu mulai atau waktu selesai tidak valid.");
  }
  if (endTime <= startTime || endTime - startTime < MIN_TRIM_DURATION_SECONDS) {
    throw new Error(
      `Durasi potongan harus lebih dari ${MIN_TRIM_DURATION_SECONDS.toFixed(1)} detik.`
    );
  }

  const ffmpeg = await loadFFmpeg(onStage);
  const { fetchFile } = await import("@ffmpeg/util");

  const safeExt = inputExt.toLowerCase().replace(/[^a-z0-9]/g, "") || "mp3";
  const jobId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const inputName = `input-${jobId}.${safeExt}`;
  const outputName = `output-${jobId}.${outputFormat}`;

  const progressHandler = ({ progress }: { progress: number }) => {
    const clamped = Math.min(Math.max(progress, 0), 1);
    onProgress?.(clamped);
  };

  ffmpeg.on("progress", progressHandler);

  try {
    onStage?.("Menyiapkan berkas audio...");
    onProgress?.(0.05);
    const inputData = await fetchFile(file);
    await ffmpeg.writeFile(inputName, inputData);

    const clipDuration = endTime - startTime;
    const startArg = Math.max(0, startTime).toFixed(3);
    const durationArg = clipDuration.toFixed(3);
    const filters = buildAudioFilterChain(effects, clipDuration);

    const args = ["-ss", startArg, "-t", durationArg, "-i", inputName, "-vn"];
    if (filters.length > 0) {
      args.push("-af", filters.join(","));
    }

    if (outputFormat === "mp3") {
      args.push("-c:a", "libmp3lame", "-q:a", "2", outputName);
    } else {
      args.push("-c:a", "pcm_s16le", outputName);
    }

    onStage?.(
      outputFormat === "mp3"
        ? "Memotong dan mengodekan ke MP3..."
        : "Memotong dan mengodekan ke WAV..."
    );

    const exitCode = await ffmpeg.exec(args);
    if (exitCode !== 0) {
      throw new Error(
        `FFmpeg berhenti dengan kode ${exitCode}. Periksa format berkas audio sumber.`
      );
    }

    onStage?.("Menyiapkan berkas unduhan...");
    onProgress?.(0.98);
    const outputData = await ffmpeg.readFile(outputName);

    if (typeof outputData === "string") {
      throw new Error("Keluaran FFmpeg tidak berupa data biner audio.");
    }

    const copied = new Uint8Array(outputData.byteLength);
    copied.set(outputData);
    const mimeType = outputFormat === "mp3" ? "audio/mpeg" : "audio/wav";
    onProgress?.(1);
    return new Blob([copied.buffer], { type: mimeType });
  } finally {
    ffmpeg.off("progress", progressHandler);
    await Promise.allSettled([ffmpeg.deleteFile(inputName), ffmpeg.deleteFile(outputName)]);
  }
}

export interface RenderLyricVideoParams {
  audioBlob: File | Blob;
  audioExt: string;
  startTime: number;
  endTime: number;
  effects?: AudioEffects;
  items: SyncedLyricItem[];
  title: string;
  aspectRatio: CanvasAspectRatio;
  theme: CanvasThemeId;
  fps?: number;
  onProgress?: (ratio: number) => void;
  onStage?: (stage: string) => void;
}

export async function renderLyricVideoMp4({
  audioBlob,
  audioExt,
  startTime,
  endTime,
  effects,
  items,
  title,
  aspectRatio,
  theme,
  fps = 12,
  onProgress,
  onStage,
}: RenderLyricVideoParams): Promise<Blob> {
  if (typeof document === "undefined") {
    throw new Error("Render video hanya dapat dijalankan di browser.");
  }

  const speed = effects?.playbackSpeed && effects.playbackSpeed > 0 ? effects.playbackSpeed : 1;
  const outputDuration = Math.max(0.5, (endTime - startTime) / speed);
  if (outputDuration > 90) {
    throw new Error("Render video browser dibatasi maksimal 90 detik per klip.");
  }

  onStage?.("Menyiapkan audio klip...");
  onProgress?.(0.05);
  const trimmedAudio = await trimAudio({
    file: audioBlob,
    inputExt: audioExt,
    startTime,
    endTime,
    outputFormat: "mp3",
    effects,
  });

  const ffmpeg = await loadFFmpeg(onStage);
  const { fetchFile } = await import("@ffmpeg/util");

  const dims = CANVAS_DIMENSIONS[aspectRatio];
  const canvas = document.createElement("canvas");
  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Browser gagal membuat konteks HTML5 Canvas 2D.");
  }

  const jobId = `vid-${Date.now().toString(36)}`;
  const audioName = `${jobId}-audio.mp3`;
  const outputName = `${jobId}-out.mp4`;
  const frameNames: string[] = [];

  try {
    await ffmpeg.writeFile(audioName, await fetchFile(trimmedAudio));

    const totalFrames = Math.max(1, Math.ceil(outputDuration * fps));
    onStage?.(`Menggambar ${totalFrames} frame lirik...`);

    for (let i = 0; i < totalFrames; i++) {
      const t = i / fps;
      drawLyricCanvasFrame(ctx, {
        width: dims.width,
        height: dims.height,
        title,
        currentTime: t,
        duration: outputDuration,
        items,
        theme,
      });

      const frameBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error("Gagal membuat frame JPEG."))),
          "image/jpeg",
          0.86
        );
      });

      const frameName = `${jobId}-f${String(i).padStart(4, "0")}.jpg`;
      frameNames.push(frameName);
      await ffmpeg.writeFile(frameName, new Uint8Array(await frameBlob.arrayBuffer()));

      if (i % 4 === 0 || i === totalFrames - 1) {
        onProgress?.(0.1 + 0.55 * ((i + 1) / totalFrames));
      }
    }

    onStage?.("Mengodekan video MP4 (H.264 + AAC)...");
    const exitCode = await ffmpeg.exec([
      "-framerate",
      String(fps),
      "-i",
      `${jobId}-f%04d.jpg`,
      "-i",
      audioName,
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-crf",
      "24",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-shortest",
      "-movflags",
      "+faststart",
      outputName,
    ]);

    if (exitCode !== 0) {
      throw new Error(`FFmpeg gagal mengodekan MP4 (kode ${exitCode}).`);
    }

    onStage?.("Menyiapkan berkas unduhan MP4...");
    onProgress?.(0.96);
    const data = await ffmpeg.readFile(outputName);
    if (typeof data === "string") {
      throw new Error("Keluaran video FFmpeg tidak valid.");
    }

    const copied = new Uint8Array(data.byteLength);
    copied.set(data);
    onProgress?.(1);
    return new Blob([copied.buffer], { type: "video/mp4" });
  } finally {
    await Promise.allSettled([
      ffmpeg.deleteFile(audioName),
      ffmpeg.deleteFile(outputName),
      ...frameNames.map((name) => ffmpeg.deleteFile(name)),
    ]);
  }
}
