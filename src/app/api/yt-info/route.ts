import { NextRequest, NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Ytdl } from "@distube/ytdl-core";
import {
  MAX_YOUTUBE_DURATION_SECONDS,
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

async function findYtDlp(): Promise<string | null> {
  for (const bin of YT_DLP_CANDIDATES) {
    try {
      await execFileAsync(bin, ["--version"], { timeout: 3000 });
      return bin;
    } catch {
      continue;
    }
  }
  return null;
}

export interface YouTubeInfoResponse {
  videoId: string;
  normalizedUrl: string;
  title: string;
  author: string;
  duration: number;
  thumbnail: string;
  exceedsLimit: boolean;
  source: "yt-dlp" | "ytdl-core" | "oembed";
}

function buildThumbnail(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  let body: { url?: unknown };
  try {
    body = (await request.json()) as { url?: unknown };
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

  const { normalizedUrl, videoId } = validation;
  const fallbackThumb = buildThumbnail(videoId);

  // 1. Primary: yt-dlp (if installed on server)
  const ytDlpBin = await findYtDlp();
  if (ytDlpBin) {
    try {
      const { stdout } = await execFileAsync(
        ytDlpBin,
        ["--dump-single-json", "--no-playlist", "--no-warnings", normalizedUrl],
        { timeout: 25_000, maxBuffer: 10 * 1024 * 1024 }
      );
      const info = JSON.parse(stdout) as {
        title?: string;
        uploader?: string;
        channel?: string;
        duration?: number;
        thumbnail?: string;
      };
      const duration = Number(info.duration ?? 0);
      const payload: YouTubeInfoResponse = {
        videoId,
        normalizedUrl,
        title: info.title?.trim() || "Video YouTube",
        author: info.uploader?.trim() || info.channel?.trim() || "Channel YouTube",
        duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
        thumbnail: info.thumbnail?.startsWith("https://i.ytimg.com/")
          ? info.thumbnail
          : fallbackThumb,
        exceedsLimit: duration > MAX_YOUTUBE_DURATION_SECONDS,
        source: "yt-dlp",
      };
      return NextResponse.json(payload);
    } catch {
      // fall through to ytdl-core / oEmbed
    }
  }

  // 2. Fallback: @distube/ytdl-core
  try {
    const ytdl = new Ytdl();
    const info = await ytdl.getInfo(normalizedUrl);
    const duration = Number(info.videoDetails.lengthSeconds ?? 0);
    const payload: YouTubeInfoResponse = {
      videoId,
      normalizedUrl,
      title: info.videoDetails.title?.trim() || "Video YouTube",
      author: info.videoDetails.author?.name?.trim() || "Channel YouTube",
      duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
      thumbnail: fallbackThumb,
      exceedsLimit: duration > MAX_YOUTUBE_DURATION_SECONDS,
      source: "ytdl-core",
    };
    return NextResponse.json(payload);
  } catch {
    // fall through to oEmbed
  }

  // 3. Final metadata fallback: YouTube public oEmbed endpoint
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(normalizedUrl)}&format=json`;
    const res = await fetch(oembedUrl, {
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as {
        title?: string;
        author_name?: string;
      };
      const payload: YouTubeInfoResponse = {
        videoId,
        normalizedUrl,
        title: data.title?.trim() || "Video YouTube",
        author: data.author_name?.trim() || "Channel YouTube",
        duration: 0,
        thumbnail: fallbackThumb,
        exceedsLimit: false,
        source: "oembed",
      };
      return NextResponse.json(payload);
    }
    if (res.status === 404 || res.status === 401 || res.status === 403) {
      return NextResponse.json(
        { error: "Video YouTube tidak ditemukan, bersifat privat, atau embedding dibatasi." },
        { status: 422 }
      );
    }
  } catch {
    // handled below
  }

  return NextResponse.json(
    { error: "Gagal mengambil metadata video YouTube. Periksa tautan atau koneksi internet." },
    { status: 502 }
  );
}
