import { NextRequest, NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Ytdl, chooseFormat, Quality } from "@distube/ytdl-core";
import {
  MAX_LOCAL_FILE_SIZE_BYTES,
  MAX_YOUTUBE_DURATION_SECONDS,
  MIN_TRIM_DURATION_SECONDS,
  sanitizeFilename,
  validateYouTubeUrl,
} from "@/lib/validation";

export const runtime = "nodejs";

const execFileAsync = promisify(execFile);

const YT_DLP_CANDIDATES = [
  "yt-dlp",
  "/opt/homebrew/bin/yt-dlp",
  "/usr/local/bin/yt-dlp",
  "/usr/bin/yt-dlp",
];

const FFMPEG_CANDIDATES = [
  "ffmpeg",
  "/opt/homebrew/bin/ffmpeg",
  "/usr/local/bin/ffmpeg",
  "/usr/bin/ffmpeg",
];

type OutputFormat = "mp3" | "wav";
type Mp3Bitrate = "192" | "320";

interface TrimParams {
  startTime: number;
  endTime: number;
}

async function findExecutable(candidates: string[]): Promise<string | null> {
  for (const bin of candidates) {
    try {
      await execFileAsync(bin, ["-version"], { timeout: 3000 });
      return bin;
    } catch {
      try {
        await execFileAsync(bin, ["--version"], { timeout: 3000 });
        return bin;
      } catch {
        continue;
      }
    }
  }
  return null;
}

function classifyYouTubeError(rawMessage: string): { status: number; message: string } {
  const lower = rawMessage.toLowerCase();

  if (
    lower.includes("not a youtube video url") ||
    lower.includes("invalid url") ||
    lower.includes("invalid_argument")
  ) {
    return {
      status: 400,
      message: "URL YouTube tidak valid atau ID video tidak dikenali.",
    };
  }

  if (
    lower.includes("private video") ||
    lower.includes("members-only") ||
    lower.includes("age-restricted") ||
    lower.includes("sign in to confirm your age")
  ) {
    return {
      status: 422,
      message: "Video YouTube bersifat privat atau dibatasi usia sehingga tidak dapat diunduh.",
    };
  }

  if (
    lower.includes("video unavailable") ||
    lower.includes("not available in your country") ||
    lower.includes("removed")
  ) {
    return {
      status: 422,
      message: "Video YouTube tidak tersedia atau dibatasi wilayah.",
    };
  }

  if (
    lower.includes("sign in to confirm") ||
    lower.includes("bot") ||
    lower.includes("403") ||
    lower.includes("status code: 403") ||
    lower.includes("could not extract")
  ) {
    return {
      status: 503,
      message:
        "YouTube membatasi permintaan otomatis dari server ini. Pasang yt-dlp versi terbaru (brew install yt-dlp) atau unggah berkas audio secara lokal.",
    };
  }

  return {
    status: 500,
    message: `Gagal mengekstrak audio dari YouTube: ${rawMessage.slice(0, 220)}`,
  };
}

async function extractWithYtDlp(
  ytDlpBin: string,
  ffmpegBin: string | null,
  normalizedUrl: string,
  outputFormat: OutputFormat,
  bitrate: Mp3Bitrate,
  trim: TrimParams | null
): Promise<NextResponse> {
  const metaArgs = [
    "--dump-single-json",
    "--no-playlist",
    "--no-warnings",
    normalizedUrl,
  ];

  const { stdout } = await execFileAsync(ytDlpBin, metaArgs, {
    timeout: 30_000,
    maxBuffer: 10 * 1024 * 1024,
  });

  const info = JSON.parse(stdout) as { title?: string; duration?: number };
  const title = info.title?.trim() || "youtube-audio";
  const fullDuration = Number(info.duration ?? 0);

  if (!trim && fullDuration > MAX_YOUTUBE_DURATION_SECONDS) {
    const mins = Math.ceil(fullDuration / 60);
    return NextResponse.json(
      {
        error: `Durasi video (${mins} menit) melebihi batas maksimum 15 menit. Aktifkan Potong Langsung untuk mengambil sebagian.`,
      },
      { status: 413 }
    );
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "wavecut-yt-"));
  try {
    const outputTemplate = path.join(tmpDir, "audio.%(ext)s");
    const dlArgs = ["-x", "--audio-format", outputFormat];

    if (outputFormat === "mp3") {
      dlArgs.push("--audio-quality", `${bitrate}K`);
    }

    dlArgs.push("--no-playlist", "--no-warnings", "-o", outputTemplate);

    if (ffmpegBin) {
      dlArgs.push("--ffmpeg-location", path.dirname(ffmpegBin));
    }

    dlArgs.push(normalizedUrl);

    await execFileAsync(ytDlpBin, dlArgs, {
      timeout: 120_000,
      maxBuffer: 5 * 1024 * 1024,
    });

    const files = await fs.readdir(tmpDir);
    const audioFile =
      files.find((f) => f.endsWith(`.${outputFormat}`)) ??
      files.find((f) => f.endsWith(".mp3")) ??
      files[0];

    if (!audioFile) {
      return NextResponse.json(
        { error: "Berkas audio hasil ekstraksi tidak ditemukan." },
        { status: 500 }
      );
    }

    let finalPath = path.join(tmpDir, audioFile);
    let finalDuration = fullDuration;

    if (trim && ffmpegBin) {
      const slicedPath = path.join(tmpDir, `trimmed.${outputFormat}`);
      const ffArgs = [
        "-y",
        "-ss",
        trim.startTime.toFixed(3),
        "-to",
        trim.endTime.toFixed(3),
        "-i",
        finalPath,
        "-vn",
      ];
      if (outputFormat === "wav") {
        ffArgs.push("-c:a", "pcm_s16le", slicedPath);
      } else {
        ffArgs.push("-c:a", "libmp3lame", "-b:a", `${bitrate}k`, slicedPath);
      }
      await execFileAsync(ffmpegBin, ffArgs, { timeout: 90_000 });
      finalPath = slicedPath;
      finalDuration = Math.max(0, trim.endTime - trim.startTime);
    }

    const buffer = await fs.readFile(/*turbopackIgnore: true*/ finalPath);
    if (buffer.byteLength > MAX_LOCAL_FILE_SIZE_BYTES) {
      return NextResponse.json(
        {
          error:
            "Ukuran audio hasil ekstraksi melebihi batas 50 MB. Coba gunakan format .MP3 atau aktifkan Potong Langsung.",
        },
        { status: 413 }
      );
    }

    const ext = path.extname(finalPath).replace(".", "").toLowerCase() || outputFormat;
    const contentType =
      ext === "wav"
        ? "audio/wav"
        : ext === "mp3"
          ? "audio/mpeg"
          : "application/octet-stream";
    const safeName = sanitizeFilename(title);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(buffer.byteLength),
        "Content-Disposition": `inline; filename="${safeName}.${ext}"`,
        "X-Audio-Title": encodeURIComponent(title),
        "X-Audio-Duration": String(finalDuration),
        "X-Audio-Format": ext,
        "Cross-Origin-Resource-Policy": "same-origin",
        "Cache-Control": "no-store",
      },
    });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

async function streamToBuffer(
  stream: NodeJS.ReadableStream,
  maxBytes: number
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxBytes) {
      throw new Error("FILE_TOO_LARGE");
    }
    chunks.push(buf);
  }

  return Buffer.concat(chunks);
}

async function extractWithYtdlCore(
  ffmpegBin: string | null,
  normalizedUrl: string,
  outputFormat: OutputFormat,
  bitrate: Mp3Bitrate,
  trim: TrimParams | null
): Promise<NextResponse> {
  const ytdl = new Ytdl();
  const info = await ytdl.getInfo(normalizedUrl);
  const title = info.videoDetails.title?.trim() || "youtube-audio";
  const fullDuration = Number(info.videoDetails.lengthSeconds ?? 0);

  if (!trim && fullDuration > MAX_YOUTUBE_DURATION_SECONDS) {
    const mins = Math.ceil(fullDuration / 60);
    return NextResponse.json(
      {
        error: `Durasi video (${mins} menit) melebihi batas maksimum 15 menit. Aktifkan Potong Langsung untuk mengambil sebagian.`,
      },
      { status: 413 }
    );
  }

  const format = chooseFormat(info.formats, {
    quality: Quality.HighestAudio,
    filter: { hasAudio: true, hasVideo: false },
  });

  if (!format) {
    return NextResponse.json(
      { error: "Format audio tidak ditemukan pada video YouTube tersebut." },
      { status: 422 }
    );
  }

  const audioStream = ytdl.download(info, { format });
  let rawBuffer: Buffer;
  try {
    rawBuffer = await streamToBuffer(audioStream, MAX_LOCAL_FILE_SIZE_BYTES);
  } catch (error) {
    if (error instanceof Error && error.message === "FILE_TOO_LARGE") {
      return NextResponse.json(
        { error: "Ukuran audio dari YouTube melebihi batas maksimum 50 MB." },
        { status: 413 }
      );
    }
    throw error;
  }

  const sourceExt = format.container?.toLowerCase() || "m4a";
  const safeName = sanitizeFilename(title);

  if (!ffmpegBin) {
    const contentType =
      sourceExt === "webm"
        ? "audio/webm"
        : sourceExt === "mp4" || sourceExt === "m4a"
          ? "audio/mp4"
          : "audio/mpeg";
    return new NextResponse(new Uint8Array(rawBuffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(rawBuffer.byteLength),
        "Content-Disposition": `inline; filename="${safeName}.${sourceExt}"`,
        "X-Audio-Title": encodeURIComponent(title),
        "X-Audio-Duration": String(fullDuration),
        "X-Audio-Format": sourceExt === "mp4" ? "m4a" : sourceExt,
        "Cross-Origin-Resource-Policy": "same-origin",
        "Cache-Control": "no-store",
      },
    });
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "wavecut-ytdl-"));
  try {
    const inputPath = path.join(tmpDir, `input.${sourceExt}`);
    const outputPath = path.join(tmpDir, `output.${outputFormat}`);
    await fs.writeFile(inputPath, rawBuffer);

    const ffArgs = ["-y"];
    if (trim) {
      ffArgs.push("-ss", trim.startTime.toFixed(3), "-to", trim.endTime.toFixed(3));
    }
    ffArgs.push("-i", inputPath, "-vn");

    if (outputFormat === "wav") {
      ffArgs.push("-c:a", "pcm_s16le", outputPath);
    } else {
      ffArgs.push("-c:a", "libmp3lame", "-b:a", `${bitrate}k`, outputPath);
    }

    await execFileAsync(ffmpegBin, ffArgs, { timeout: 120_000 });

    const outBuffer = await fs.readFile(outputPath);
    if (outBuffer.byteLength > MAX_LOCAL_FILE_SIZE_BYTES) {
      return NextResponse.json(
        {
          error:
            "Ukuran audio hasil konversi melebihi batas 50 MB. Coba pilih format .MP3 atau aktifkan Potong Langsung.",
        },
        { status: 413 }
      );
    }

    const finalDuration = trim ? Math.max(0, trim.endTime - trim.startTime) : fullDuration;
    const contentType = outputFormat === "wav" ? "audio/wav" : "audio/mpeg";
    return new NextResponse(new Uint8Array(outBuffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(outBuffer.byteLength),
        "Content-Disposition": `inline; filename="${safeName}.${outputFormat}"`,
        "X-Audio-Title": encodeURIComponent(title),
        "X-Audio-Duration": String(finalDuration),
        "X-Audio-Format": outputFormat,
        "Cross-Origin-Resource-Policy": "same-origin",
        "Cache-Control": "no-store",
      },
    });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  let body: {
    url?: unknown;
    format?: unknown;
    bitrate?: unknown;
    startTime?: unknown;
    endTime?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "Payload JSON tidak valid. Kirim objek dengan properti url." },
      { status: 400 }
    );
  }

  if (typeof body.url !== "string") {
    return NextResponse.json(
      { error: "Properti url harus berupa teks URL YouTube yang valid." },
      { status: 400 }
    );
  }

  const validation = validateYouTubeUrl(body.url);
  if (!validation.valid) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  let trim: TrimParams | null = null;
  if (body.startTime !== undefined || body.endTime !== undefined) {
    const startVal = Number(body.startTime ?? 0);
    const endVal = Number(body.endTime ?? 0);
    if (!Number.isFinite(startVal) || !Number.isFinite(endVal) || startVal < 0) {
      return NextResponse.json(
        { error: "Rentang waktu potong tidak valid." },
        { status: 400 }
      );
    }
    if (endVal > 0) {
      if (endVal <= startVal || endVal - startVal < MIN_TRIM_DURATION_SECONDS) {
        return NextResponse.json(
          { error: "Waktu selesai harus lebih besar dari waktu mulai." },
          { status: 400 }
        );
      }
      if (endVal - startVal > MAX_YOUTUBE_DURATION_SECONDS) {
        return NextResponse.json(
          { error: "Durasi potongan YouTube melebihi batas maksimum 15 menit." },
          { status: 413 }
        );
      }
      trim = { startTime: startVal, endTime: endVal };
    }
  }

  const outputFormat: OutputFormat = body.format === "wav" ? "wav" : "mp3";
  const bitrate: Mp3Bitrate = body.bitrate === "320" ? "320" : "192";

  const [ytDlpBin, ffmpegBin] = await Promise.all([
    findExecutable(YT_DLP_CANDIDATES),
    findExecutable(FFMPEG_CANDIDATES),
  ]);

  try {
    if (ytDlpBin) {
      return await extractWithYtDlp(
        ytDlpBin,
        ffmpegBin,
        validation.normalizedUrl,
        outputFormat,
        bitrate,
        trim
      );
    }

    return await extractWithYtdlCore(
      ffmpegBin,
      validation.normalizedUrl,
      outputFormat,
      bitrate,
      trim
    );
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : String(error);
    const classified = classifyYouTubeError(rawMessage);
    const hint = !ytDlpBin
      ? " Catatan server: yt-dlp belum terinstal di mesin ini (jalankan: brew install yt-dlp)."
      : "";

    return NextResponse.json(
      { error: `${classified.message}${hint}` },
      { status: classified.status }
    );
  }
}
