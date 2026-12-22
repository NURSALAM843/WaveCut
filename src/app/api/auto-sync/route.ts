import { NextRequest, NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { alignLyricsToChunks, type AsrChunk } from "@/lib/lyricAligner";
import { MAX_LOCAL_FILE_SIZE_BYTES } from "@/lib/validation";

export const runtime = "nodejs";

const execFileAsync = promisify(execFile);
const MAX_SYNC_DURATION_SECONDS = 10 * 60;

const FFMPEG_CANDIDATES = [
  "ffmpeg",
  "/opt/homebrew/bin/ffmpeg",
  "/usr/local/bin/ffmpeg",
  "/usr/bin/ffmpeg",
];

type WhisperPipeline = (
  audio: Float32Array,
  options?: Record<string, unknown>
) => Promise<{
  text?: string;
  chunks?: Array<{ text?: string; timestamp?: [number | null, number | null] }>;
}>;

let localWhisperPromise: Promise<WhisperPipeline> | null = null;

async function findFfmpeg(): Promise<string | null> {
  for (const bin of FFMPEG_CANDIDATES) {
    try {
      await execFileAsync(bin, ["-version"], { timeout: 3000 });
      return bin;
    } catch {
      continue;
    }
  }
  return null;
}

async function getLocalWhisperPipeline(): Promise<WhisperPipeline> {
  if (!localWhisperPromise) {
    localWhisperPromise = (async () => {
      const { pipeline } = await import("@huggingface/transformers");
      const asr = await pipeline("automatic-speech-recognition", "onnx-community/whisper-tiny", {
        dtype: "q8",
      });
      return asr as unknown as WhisperPipeline;
    })().catch((err) => {
      localWhisperPromise = null;
      throw err;
    });
  }
  return localWhisperPromise;
}

async function transcribeWithCloudWhisper(params: {
  ffmpegBin: string;
  inputPath: string;
  tmpDir: string;
  startTime: number;
  endTime: number;
  language: string;
  provider: "groq" | "openai";
  apiKey: string;
}): Promise<{ chunks: AsrChunk[]; engine: string }> {
  const slicedMp3 = path.join(params.tmpDir, "slice.mp3");
  const args = ["-y"];
  if (params.startTime > 0) args.push("-ss", params.startTime.toFixed(3));
  if (params.endTime > params.startTime) {
    args.push("-t", (params.endTime - params.startTime).toFixed(3));
  }
  args.push("-i", params.inputPath, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "64k", slicedMp3);

  await execFileAsync(params.ffmpegBin, args, { timeout: 90_000 });

  const mp3Buffer = await fs.readFile(slicedMp3);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(mp3Buffer)], { type: "audio/mpeg" }), "clip.mp3");
  form.append(
    "model",
    params.provider === "groq" ? "whisper-large-v3-turbo" : "whisper-1"
  );
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("timestamp_granularities[]", "segment");

  if (params.language === "indonesian") form.append("language", "id");
  if (params.language === "english") form.append("language", "en");

  const endpoint =
    params.provider === "groq"
      ? "https://api.groq.com/openai/v1/audio/transcriptions"
      : "https://api.openai.com/v1/audio/transcriptions";

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${params.apiKey}` },
    body: form,
    signal: AbortSignal.timeout(120_000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(
      `API ${params.provider.toUpperCase()} mengembalikan status ${response.status}: ${errText.slice(0, 180)}`
    );
  }

  const data = (await response.json()) as {
    words?: Array<{ word?: string; start?: number; end?: number }>;
    segments?: Array<{ text?: string; start?: number; end?: number }>;
  };

  const wordChunks: AsrChunk[] = (data.words ?? [])
    .map((w) => ({
      text: (w.word ?? "").trim(),
      start: Number(w.start ?? 0),
      end: Number(w.end ?? w.start ?? 0),
    }))
    .filter((c) => c.text.length > 0);

  if (wordChunks.length > 0) {
    return {
      chunks: wordChunks,
      engine: params.provider === "groq" ? "Groq Whisper Turbo" : "OpenAI Whisper",
    };
  }

  const segmentChunks: AsrChunk[] = (data.segments ?? [])
    .map((s) => ({
      text: (s.text ?? "").trim(),
      start: Number(s.start ?? 0),
      end: Number(s.end ?? s.start ?? 0),
    }))
    .filter((c) => c.text.length > 0);

  return {
    chunks: segmentChunks,
    engine: params.provider === "groq" ? "Groq Whisper Turbo" : "OpenAI Whisper",
  };
}

async function transcribeWithLocalWhisper(params: {
  ffmpegBin: string;
  inputPath: string;
  tmpDir: string;
  startTime: number;
  endTime: number;
  language: string;
}): Promise<{ chunks: AsrChunk[]; engine: string }> {
  const pcmPath = path.join(params.tmpDir, "audio-16k.f32");
  const args = ["-y"];
  if (params.startTime > 0) args.push("-ss", params.startTime.toFixed(3));
  if (params.endTime > params.startTime) {
    args.push("-t", (params.endTime - params.startTime).toFixed(3));
  }
  args.push("-i", params.inputPath, "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", pcmPath);

  await execFileAsync(params.ffmpegBin, args, { timeout: 90_000 });

  const pcmBuffer = await fs.readFile(pcmPath);
  if (pcmBuffer.byteLength < 1600) {
    return { chunks: [], engine: "Whisper Lokal (tiny q8)" };
  }

  const sampleCount = Math.floor(pcmBuffer.byteLength / 4);
  const audioData = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    audioData[i] = pcmBuffer.readFloatLE(i * 4);
  }

  const transcriber = await getLocalWhisperPipeline();
  const options: Record<string, unknown> = {
    chunk_length_s: 30,
    stride_length_s: 5,
    return_timestamps: true,
    task: "transcribe",
  };

  if (params.language === "indonesian" || params.language === "english") {
    options.language = params.language;
  }

  const output = await transcriber(audioData, options);
  const durationEstimate = sampleCount / 16000;

  const chunks: AsrChunk[] = (output.chunks ?? [])
    .map((chunk) => {
      const text = (chunk.text ?? "").trim();
      const rawStart = chunk.timestamp?.[0];
      const rawEnd = chunk.timestamp?.[1];
      const start = typeof rawStart === "number" && Number.isFinite(rawStart) ? rawStart : 0;
      const end =
        typeof rawEnd === "number" && Number.isFinite(rawEnd) && rawEnd > start
          ? rawEnd
          : Math.min(durationEstimate, start + 3);
      return { text, start, end };
    })
    .filter((chunk) => chunk.text.length > 0);

  if (chunks.length === 0 && output.text?.trim()) {
    chunks.push({
      text: output.text.trim(),
      start: 0,
      end: durationEstimate,
    });
  }

  return {
    chunks,
    engine: "Whisper Lokal (tiny q8)",
  };
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const ffmpegBin = await findFfmpeg();
  if (!ffmpegBin) {
    return NextResponse.json(
      {
        error:
          "Binary ffmpeg tidak ditemukan di server. Pasang ffmpeg (brew install ffmpeg) untuk menjalankan Auto-Sync AI.",
      },
      { status: 503 }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Request harus berupa multipart/form-data dengan berkas audio." },
      { status: 400 }
    );
  }

  const audio = formData.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) {
    return NextResponse.json(
      { error: "Berkas audio wajib dikirim untuk Auto-Sync." },
      { status: 400 }
    );
  }

  if (audio.size > MAX_LOCAL_FILE_SIZE_BYTES) {
    return NextResponse.json(
      { error: "Ukuran berkas audio melebihi batas maksimum 50 MB." },
      { status: 413 }
    );
  }

  const startRaw = Number(formData.get("startTime") ?? 0);
  const endRaw = Number(formData.get("endTime") ?? 0);
  const startTime = Number.isFinite(startRaw) && startRaw > 0 ? startRaw : 0;
  const endTime = Number.isFinite(endRaw) && endRaw > startTime ? endRaw : 0;
  const languageRaw = String(formData.get("language") ?? "auto");
  const language =
    languageRaw === "indonesian" || languageRaw === "english" ? languageRaw : "auto";
  const lyricsText = String(formData.get("lyricsText") ?? "");
  const userLines = lyricsText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (endTime > 0 && endTime - startTime > MAX_SYNC_DURATION_SECONDS) {
    return NextResponse.json(
      {
        error:
          "Durasi Auto-Sync AI melebihi 10 menit. Pilih cakupan Area Potong yang lebih pendek agar proses cepat.",
      },
      { status: 413 }
    );
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "wavecut-sync-"));
  try {
    const fileName = audio instanceof File ? audio.name : "audio.mp3";
    const ext = path.extname(fileName).replace(/[^a-zA-Z0-9.]/g, "") || ".mp3";
    const inputPath = path.join(tmpDir, `source${ext}`);
    const arrayBuffer = await audio.arrayBuffer();
    await fs.writeFile(inputPath, Buffer.from(arrayBuffer));

    const groqKey = process.env.GROQ_API_KEY?.trim();
    const openAiKey = process.env.OPENAI_API_KEY?.trim();

    let result: { chunks: AsrChunk[]; engine: string };
    if (groqKey) {
      result = await transcribeWithCloudWhisper({
        ffmpegBin,
        inputPath,
        tmpDir,
        startTime,
        endTime,
        language,
        provider: "groq",
        apiKey: groqKey,
      });
    } else if (openAiKey) {
      result = await transcribeWithCloudWhisper({
        ffmpegBin,
        inputPath,
        tmpDir,
        startTime,
        endTime,
        language,
        provider: "openai",
        apiKey: openAiKey,
      });
    } else {
      result = await transcribeWithLocalWhisper({
        ffmpegBin,
        inputPath,
        tmpDir,
        startTime,
        endTime,
        language,
      });
    }

    if (result.chunks.length === 0) {
      return NextResponse.json(
        {
          error:
            "AI tidak mendeteksi vokal atau ucapan yang jelas pada rentang audio ini. Coba perluas area potong atau gunakan pencarian LRCLIB.",
        },
        { status: 422 }
      );
    }

    if (userLines.length > 0) {
      const lastChunkEnd = result.chunks[result.chunks.length - 1]?.end ?? 0;
      const effectiveEnd = endTime > startTime ? endTime : startTime + lastChunkEnd;
      const aligned = alignLyricsToChunks({
        userLines,
        chunks: result.chunks,
        clipStartTime: startTime,
        clipEndTime: effectiveEnd,
      });
      const matchedCount = aligned.filter((l) => l.confidence === "matched").length;

      return NextResponse.json({
        mode: "aligned",
        engine: result.engine,
        matchedCount,
        totalCount: aligned.length,
        lines: aligned.map((line) => ({
          text: line.text,
          time: line.time,
          confidence: line.confidence,
          words: line.words,
        })),
      });
    }

    const transcribed = result.chunks.map((chunk) => ({
      text: chunk.text,
      time: Number((startTime + Math.max(0, chunk.start)).toFixed(3)),
      confidence: "matched" as const,
    }));

    return NextResponse.json({
      mode: "transcribed",
      engine: result.engine,
      matchedCount: transcribed.length,
      totalCount: transcribed.length,
      lines: transcribed,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { error: `Proses Auto-Sync AI gagal: ${message.slice(0, 240)}` },
      { status: 500 }
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}
